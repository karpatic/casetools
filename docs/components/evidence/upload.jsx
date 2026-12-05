import React from 'react'; 
import localforage from 'localforage'; 

import { sanitizeForKey } from './../../utils/utils.js'; 
import {getTitle} from './../../utils/gpt/getTitle.js' 
import { isImageFile, imageFileToA4PdfBlob } from './../../utils/pdf/imageToPdf.js';
import { extractHighlightsFromPdf, updateEvidenceMarkupMetadata } from './../../utils/pdf/markup.js';
import pageCount from './../../utils/pdf/pageCount.js';
import LoadingModal from './../LoadingModal.jsx';

async function readOptionalMetadata(read, timeoutMs) {
    let timer;
    try {
        return await Promise.race([
            read(),
            new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); }),
        ]);
    } catch (error) {
        console.warn('Could not read optional evidence metadata:', error);
    } finally {
        clearTimeout(timer);
    }
}

const EvidenceUpload = ({ pickedCase, cases, setCases }) => { 
    const [files, setFiles] = React.useState([]); 
    const [uploading, setUploading] = React.useState(false); 
    const [currentFileIndex, setCurrentFileIndex] = React.useState(0); 
    const [uploadProgress, setUploadProgress] = React.useState(0); 
    const [uploadMessage, setUploadMessage] = React.useState('');

    const handleFileChange = (event) => { 
        // Convert FileList object to array for easier manipulation 
        const fileArray = Array.from(event.target.files); 
        setFiles(prevFiles => [...prevFiles, ...fileArray]); 
        event.target.value = '';
    }; 

    const handleFolderChange = (event) => { 
        // Convert FileList object to array for easier manipulation 
        const fileArray = Array.from(event.target.files); 
        setFiles(prevFiles => [...prevFiles, ...fileArray]); 
        event.target.value = '';
    }; 

    const removeFile = (indexToRemove) => { 
        setFiles(prevFiles => prevFiles.filter((_, index) => index !== indexToRemove)); 
    }; 

    const handleUpload = async () => { 
        if (uploading || files.length === 0) return;
        const lastPacketNumber = Math.max(0, ...Object.keys(cases[pickedCase] || {})
            .filter(key => /^evidencePacket_\d+$/.test(key))
            .map(key => Number(key.split('_')[1])));

        if (!lastPacketNumber) {
            alert('You must create a packet first'); 
            return false; 
        } 

        setUploading(true); 
        setCurrentFileIndex(0); 
        setUploadProgress(0); 
        setUploadMessage('');

        const failedFiles = [];
        let skippedTitles = 0;
        try {
            for (const [index, file] of files.entries()) {
                setCurrentFileIndex(index);
                setUploadProgress(Math.round((index / files.length) * 100));
                try {
                    const convertImage = isImageFile(file);
                    const fileName = convertImage ? file.name.replace(/\.(jpe?g|png)$/i, '.pdf') : file.name;
                    const blob = convertImage ? await imageFileToA4PdfBlob(file) : file;
                    const storageKey = `${pickedCase}_${sanitizeForKey(fileName)}`;
                    const isPdf = fileName.toLowerCase().endsWith('.pdf');
                    const oldFile = cases[pickedCase].evidence?.find(item => item.fileName === fileName);
                    await localforage.setItem(storageKey, blob);

                    const [highlightedSelections, titleMetadata, pages] = await Promise.all([
                        isPdf && readOptionalMetadata(() => extractHighlightsFromPdf(blob), 10000),
                        isPdf && !oldFile?.title && localStorage.getItem('apiKey') &&
                            readOptionalMetadata(() => getTitle(cases, pickedCase, fileName), 20000),
                        isPdf && readOptionalMetadata(async () => pageCount(await blob.arrayBuffer()), 10000),
                    ]);
                    if (isPdf && !oldFile?.title && !titleMetadata?.title) skippedTitles++;

                    setCases(previous => {
                        const currentCase = previous[pickedCase];
                        if (!currentCase) return previous;
                        const evidence = currentCase.evidence || [];
                        const existing = evidence.find(item => item.fileName === fileName);
                        const entry = updateEvidenceMarkupMetadata({
                            ...existing,
                            ...(titleMetadata?.title ? titleMetadata : {}),
                            title: existing?.title || titleMetadata?.title || fileName,
                            pages: pages || titleMetadata?.pages || existing?.pages,
                            fileName,
                            storageKey,
                            evidencePacket: existing?.evidencePacket || lastPacketNumber,
                            fileSize: blob.size,
                        }, highlightedSelections, { replace: true });
                        return {
                            ...previous,
                            [pickedCase]: {
                                ...currentCase,
                                evidence: [...evidence.filter(item => item.fileName !== fileName), entry],
                            },
                        };
                    });
                } catch (error) {
                    console.error('Could not save evidence:', error);
                    failedFiles.push(file);
                }
            }
        } finally {
            setUploading(false);
            setFiles(failedFiles);
            setUploadMessage([
                failedFiles.length ? `Could not save ${failedFiles.length} file(s). Retry the selected files.` : '',
                skippedTitles ? `Used the filename as the title for ${skippedTitles} file(s). You can edit titles in the evidence table.` : '',
            ].filter(Boolean).join(' '));
        }
    };

    return (
        <div>
            <LoadingModal show={uploading} title="Processing evidence">
                <div className="progress mb-2">
                    <div 
                        className="progress-bar" 
                        role="progressbar" 
                        style={{width: `${uploadProgress}%`}} 
                        aria-valuenow={uploadProgress} 
                        aria-valuemin="0" 
                        aria-valuemax="100"
                    >
                        {uploadProgress}%
                    </div>
                </div>
                <p>Uploading file {currentFileIndex + 1} of {files.length}: {files[currentFileIndex]?.name}</p>
            </LoadingModal>
            {uploadMessage && <p role="status">{uploadMessage}</p>}
            <div className="mb-3">
                <div className="mb-2">
                    <label className="me-3">Select individual files:</label>
                    <input type="file" multiple accept="application/pdf,image/jpeg,image/jpg,image/png" onChange={handleFileChange} disabled={uploading} className="form-control" />
                </div>
                
                <div>
                    <label className="me-3">Or select a folder:</label>
                    <input 
                        type="file" 
                        webkitdirectory="true" 
                        directory="true" 
                        onChange={handleFolderChange} 
                        disabled={uploading}
                        className="form-control" 
                    />
                </div>
            </div>

            {files.length > 0 && (
                <div className="mb-3">
                    <h5>Selected Files ({files.length})</h5>
                    <div style={{maxHeight: '300px', overflowY: 'auto'}} className="border rounded p-2">
                        <ul className="list-group">
                            {files.map((file, index) => (
                                <li key={index} className="list-group-item d-flex justify-content-between align-items-center">
                                    <div className="text-truncate" style={{maxWidth: '80%'}}>
                                        {file.name} <small className="text-muted">({(file.size / 1024).toFixed(1)} KB)</small>
                                    </div>
                                    <button 
                                        className="btn btn-sm btn-outline-danger" 
                                        onClick={() => removeFile(index)}
                                        disabled={uploading}
                                    >
                                        ✕
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>
            )}

            <button 
                onClick={handleUpload} 
                disabled={uploading || files.length === 0} 
                className="btn btn-primary"
            >
                {uploading ? 'Uploading...' : `Upload ${files.length} Evidence File${files.length !== 1 ? 's' : ''}`}
            </button>
        </div>
    );
};

export default EvidenceUpload;
