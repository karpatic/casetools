// EvidencePackets.jsx
 
import React from 'react';
import { sanitizeForKey } from './../../utils/utils.js';
import {getTitle} from './../../utils/gpt/getTitle.js' 
import EvidenceUpload from './upload.jsx';
import LoadingModal from '../LoadingModal.jsx';
import showToast from '../showToast.js';
import localforage from 'localforage';
import { extractHighlightsFromPdf, updateEvidenceMarkupMetadata } from './../../utils/pdf/markup.js';

const pdfjsCaseViewerUrl = new URL('./pdfjs-case-viewer.html', document.baseURI);
const release = document.querySelector('meta[name="casetools-release"]')?.content;
if (release) pdfjsCaseViewerUrl.searchParams.set('v', release);
const PDFJS_CASE_VIEWER_URL = pdfjsCaseViewerUrl.href;

// evidence, setEvidence 
const EvidenceTable = ({ cases, setCases, pickedCase, setMarkupFilename }) => { 
    const [evidence, setEvidence] = React.useState(cases[pickedCase]?.evidence || []);
    const [packetNumber, setPacketNumber] = React.useState(Math.max(...Object.keys(cases[pickedCase])
    .filter(key => key.startsWith('evidencePacket_'))
    .map(key => parseInt(key.split('_')[1]))));
    const [searchFilter, setSearchFilter] = React.useState("");  
    const [pdfViewerVisible, setPdfViewerVisible] = React.useState(false);
    const [pdfViewerKey, setPdfViewerKey] = React.useState(0);
    const [pdfViewerStatus, setPdfViewerStatus] = React.useState('');
    const [pdfFilename, setPdfFilename] = React.useState(null);
    const [showUpload, setShowUpload] = React.useState(false);  
    const [deletingEvidence, setDeletingEvidence] = React.useState(false);
    const pdfIframeRef = React.useRef(null);
    const pdfDocumentRef = React.useRef(null);
    const evidenceRef = React.useRef(evidence);

    React.useEffect(() => {
        evidenceRef.current = evidence;
    }, [evidence]);

    // update evidence when cases[pickedCase].evidence changes
    React.useEffect(() => { 
        setEvidence(cases[pickedCase]?.evidence || []); 
        if(pdfFilename) { viewPdf(pdfFilename); }
    }, [cases[pickedCase]?.evidence]);

    React.useEffect(() => {
        console.log('CASES UPDATED', cases);
    }, [cases]);
        

    React.useEffect(() => { 
        console.log('PDF FILENAME UPDATED', pdfFilename);
        if (pdfFilename) { viewPdf(pdfFilename); } 
    }, [pdfFilename] );

    const dateEditor = (cell, onRendered, success, cancel) => {
        const cellValue = cell.getValue() ? cell.getValue().split('/').reverse().join('-') : '';
        const input = document.createElement("input");
        input.setAttribute("type", "date");
        input.style.padding = "4px";
        input.style.width = "100%";
        input.style.boxSizing = "border-box";
        input.value = cellValue;

        onRendered(() => {
            input.focus();
            input.style.height = "100%";
        });

        const onChange = () => {
            if (input.value !== cellValue) {
                success(input.value.split('-').reverse().join('/'));
            } else {
                cancel();
            }
        };

        input.addEventListener("blur", onChange);
        input.addEventListener("keydown", (e) => {
            if (e.keyCode === 13) {
                onChange();
            }
            if (e.keyCode === 27) {
                cancel();
            }
        });

        return input;
    };

    const typeEditor = (cell, onRendered, success, cancel) => {
        const input = document.createElement("select");
        const options = ['personal statement', 'general country conditions', 'expert statement', 'official report', 'newspaper reporting', 'supporting document'];
        options.forEach(option => {
            const optionElement = document.createElement("option");
            optionElement.value = option;
            optionElement.text = option;
            input.appendChild(optionElement);
        });
        input.value = cell.getValue() || 'supporting document';
    
        onRendered(() => {
            input.focus();
            input.style.height = "100%";
        });
    
        const onChange = () => {
            success(input.value);
        };
    
        input.addEventListener("blur", onChange);
        input.addEventListener("change", onChange);
        input.addEventListener("keydown", (e) => {
            if (e.keyCode === 13) {
                onChange();
            }
            if (e.keyCode === 27) {
                cancel();
            }
        });
    
        return input;
    };
    const viewPdf = async (fileName) => {
        console.log('viewPdf', fileName); 
        let fname = sanitizeForKey(fileName);
        const fileKey = `${pickedCase}_${fname}`;
        const markupKey = fileKey.replace(/\.pdf$/i, "_markup.pdf");
        const markupFile = await localforage.getItem(markupKey);
        const originalFile = await localforage.getItem(fileKey);
        const file = markupFile || originalFile;

        if (!file) {
            pdfDocumentRef.current = null;
            setPdfViewerStatus(`Could not find ${fileName}.`);
            setPdfViewerVisible(false);
            return;
        }

        pdfDocumentRef.current = {
            bytes: await file.arrayBuffer(),
            fileKey,
            fileName,
            markupKey,
            sourceKey: markupFile ? markupKey : fileKey,
        };
        setPdfViewerStatus(`Loading ${fileName}...`);
        setPdfViewerVisible(true);
        setPdfViewerKey(prev => prev + 1);
    };

    const postPdfToViewer = () => {
        const iframeWindow = pdfIframeRef.current?.contentWindow;
        const pdfDocument = pdfDocumentRef.current;
        if (!iframeWindow || !pdfDocument?.bytes) return;

        const pdfBytes = pdfDocument.bytes.slice(0);
        iframeWindow.postMessage({
            type: 'case-tools-open-pdf',
            fileName: pdfDocument.fileName,
            pdfBytes,
        }, window.location.origin, [pdfBytes]);
    };

    const saveAnnotatedPdf = async ({ fileName, pdfBytes }) => {
        const pdfDocument = pdfDocumentRef.current;
        if (!pdfDocument || pdfDocument.fileName !== fileName) {
            setPdfViewerStatus('Save ignored because the active PDF changed.');
            return;
        }

        const bytes = pdfBytes instanceof ArrayBuffer ? pdfBytes : new Uint8Array(pdfBytes).buffer;
        const annotatedPdf = new Blob([bytes], { type: 'application/pdf' });
        await localforage.setItem(pdfDocument.fileKey, annotatedPdf);
        await localforage.removeItem(pdfDocument.markupKey);
        let highlightedSelections = null;

        try {
            highlightedSelections = await extractHighlightsFromPdf(annotatedPdf);
        } catch (error) {
            console.warn(`Could not extract highlighted text from ${fileName}:`, error);
        }

        if (pdfDocumentRef.current !== pdfDocument) return;
        pdfDocumentRef.current = {
            ...pdfDocument,
            bytes: bytes.slice(0),
            sourceKey: pdfDocument.fileKey,
        };

        const updatedEvidence = evidenceRef.current.map(item => (
            item.fileName === fileName
                ? updateEvidenceMarkupMetadata({
                    ...item,
                    storageKey: pdfDocument.fileKey,
                    fileSize: annotatedPdf.size
                }, highlightedSelections)
                : item
        ));
        setEvidence(updatedEvidence);
        setCases(prevCases => ({
            ...prevCases,
            [pickedCase]: {
                ...prevCases[pickedCase],
                evidence: updatedEvidence
            }
        }));
        setPdfViewerStatus(
            Array.isArray(highlightedSelections)
                ? `Saved annotations into ${fileName}. Recorded ${highlightedSelections.length} highlighted quote${highlightedSelections.length === 1 ? '' : 's'}.`
                : `Saved annotations into ${fileName}.`
        );
    };

    React.useEffect(() => {
        const handlePdfViewerMessage = event => {
            if (event.origin !== window.location.origin) return;
            if (event.source !== pdfIframeRef.current?.contentWindow) return;

            const message = event.data || {};
            if (message.type === 'case-tools-pdfjs-ready') {
                postPdfToViewer();
                return;
            }

            if (message.type === 'case-tools-pdfjs-saved') {
                saveAnnotatedPdf(message).catch(error => {
                    console.error('Failed to save annotated PDF:', error);
                    setPdfViewerStatus(`Save failed: ${error.message}`);
                });
                return;
            }

            if (message.type === 'case-tools-pdfjs-status') {
                setPdfViewerStatus(message.message || '');
                return;
            }

            if (message.type === 'case-tools-pdfjs-error') {
                setPdfViewerStatus(`${message.message || 'PDF.js viewer error'} ${message.detail || ''}`.trim());
            }
        };

        window.addEventListener('message', handlePdfViewerMessage);
        return () => window.removeEventListener('message', handlePdfViewerMessage);
    });

    const highlightRowAndColumn = (cell) => {
        const tableElement = document.querySelector("#evidence-table");
        if (!tableElement) return;

        // Remove existing highlights
        tableElement.querySelectorAll(".highlighted-row, .highlighted-column").forEach(el => {
            el.classList.remove("highlighted-row", "highlighted-column");
        });

        // Highlight the row
        const rowElement = cell.getRow().getElement();
        rowElement.classList.add("highlighted-row");

        // Highlight the column
        const columnField = cell.getField();
        tableElement.querySelectorAll(`.tabulator-cell[tabulator-field="${columnField}"]`).forEach(el => {
            el.classList.add("highlighted-column");
        });
    };

    let tabulatorInstance = null; // Replace ref with a variable

    const calculateTabLetter = (evidencePacket, sortId) => {
        if (!evidencePacket || !sortId) return '';
        
        const packetKey = `evidencePacket_${evidencePacket}`;
        const packetConfig = cases[pickedCase]?.[packetKey];
        
        if (!packetConfig || !packetConfig.startLetter) return '';
        
        const startLetter = packetConfig.startLetter.toUpperCase();
        const sortIdNum = parseInt(sortId);
        
        if (isNaN(sortIdNum) || sortIdNum < 1) return '';
        
        // Calculate tab letter (A=1, B=2, etc.)
        const tabIndex = sortIdNum - 1;
        const startCharCode = startLetter.charCodeAt(0);
        const tabCharCode = startCharCode + tabIndex;
        
        // Handle single letters (A-Z)
        if (tabCharCode <= 90) {
            return String.fromCharCode(tabCharCode);
        }
        
        // Handle double letters (AA-ZZ)
        const doubleLetterRange = 26; // AA through ZZ
        if (tabCharCode <= 90 + doubleLetterRange) {
            const overflow = tabCharCode - 90;
            const overflowLetter = String.fromCharCode(64 + overflow);
            return overflowLetter + overflowLetter;
        }
        
        // Handle triple letters (AAA, BBB, etc.)
        const tripleLetterStart = 90 + doubleLetterRange + 1;
        const tripleOverflow = tabCharCode - tripleLetterStart + 1;
        const tripleOverflowLetter = String.fromCharCode(64 + tripleOverflow);
        return tripleOverflowLetter + tripleOverflowLetter + tripleOverflowLetter;
    };

    React.useEffect(() => {
        //  item.evidencePacket == packetNumber
        let filteredEvidence = evidence.filter(item => (item.fileName?.includes(searchFilter) || item.title?.includes(searchFilter)));

        // Initialize Tabulator and store the instance in the variable
        if (!tabulatorInstance) {
            tabulatorInstance = new Tabulator("#evidence-table", {
                data: filteredEvidence,
                renderHorizontal: "virtual",
                maxHeight: "820px",
                maxWidth: "90%",
                columns: [
                    { title: "Packet #", field: "evidencePacket", editor: "input", headerFilter: "input" },
                    { title: "Tab", 
                        field: "tab", 
                        formatter: (cell) => {
                            const row = cell.getRow();
                            const data = row.getData();
                            return calculateTabLetter(data.evidencePacket, data.sortId);
                        },
                        width: 60,
                        hozAlign: "center",
                        headerSort: false
                    },
                    { title: "Markup", 
                        field: "markup", 
                        formatter:  (cell) => {
                            const button = document.createElement("button");
                            button.innerHTML = "Markup";
                            button.className = "btn btn-secondary btn-sm";
                            button.onclick = async () => {
                                const row = cell.getRow();
                                const fileName = row.getData().fileName;
                                setMarkupFilename(fileName);
                                setPdfFilename(fileName); 
                            };
                            return button;
                        }, 
                        hozAlign: "center", 
                        headerSort: false 
                    },
                    { title: "Create Title", 
                        field: "createTitle", 
                        formatter: (cell, formatterParams, onRendered) => {
                            const button = document.createElement("button");
                            button.innerHTML = "Create Title";
                            button.className = "btn btn-secondary btn-sm";
                            button.onclick = async () => {
                                const row = cell.getRow();
                                const fileName = row.getData().fileName;
                                try {
                                    const titleObj = await getTitle(cases, pickedCase, fileName);
                                    console.log('Generated Title:', titleObj);
                                    // now update evidence
                                    const updatedEvidence = [...evidence];
                                    const rowIndex = row.getPosition() -1;
                                    updatedEvidence[rowIndex] = { ...updatedEvidence[rowIndex], ...titleObj };
                                    setEvidence(updatedEvidence);
                                } catch (error) {
                                    console.error('Error generating title:', error);
                                }
                            };
                            return button;
                        }, 
                        hozAlign: "center", 
                        headerSort: false 
                    },
                    { title: "sortId", field: "sortId", editor: "input" },
                    { title: "Type", field: "type", editor: typeEditor, width: 200  },
                    { title: "View PDF", 
                        field: "viewPdf", formatter: (cell, formatterParams, onRendered) => {
                        const button = document.createElement("button");
                        button.innerHTML = "View PDF";
                        button.className = "btn btn-info btn-sm";
                        button.onclick = () => {
                            const row = cell.getRow();
                            const fileName = row.getData().fileName;
                            setPdfFilename(fileName);  
                        };
                        return button;
                    }, hozAlign: "center", headerSort: false },
                    { title: "Title", 
                        field: "title", 
                        editor: "input", 
                        width: 600,
                        formatter: "textarea",
                        cellVertAlign: "top"
                    }, 
                    { title: "Pages", field: "pages", editor: "input" },
                    { title: "Translated", field: "translated", editor: "input", width: 100  },
                    { title: "Date", field: "date", editor: dateEditor, width: 100  }, 
                    { title: "Summary", field: "summary", editor: "textarea", width: 300  }, 
                    { title: "Remove", 
                        field: "actions", 
                        formatter: (cell, formatterParams, onRendered) => {
                            const button = document.createElement("button");
                            button.innerHTML = "Remove";
                            button.className = "btn btn-danger btn-sm";
                            button.onclick = () => {
                                const row = cell.getRow();
                                const fileName = row.getData().fileName;
                                const updatedEvidence = evidence.filter(item => item.fileName !== fileName);
                                setEvidence(updatedEvidence);
                                setCases(prevCases => ({
                                    ...prevCases,
                                    [pickedCase]: {
                                        ...prevCases[pickedCase],
                                        evidence: updatedEvidence
                                    }
                                }));
                            };
                            return button;
                        }, 
                        hozAlign: "center", 
                        headerSort: false 
                    },
                    { title: "Clear", 
                        field: "clear", 
                        formatter: (cell, formatterParams, onRendered) => {
                            const row = cell.getRow();
                            const data = row.getData();
                            
                            // Only show button if extractedSelections exist
                            if (!data.extractedSelections || data.extractedSelections.length === 0) {
                                return "";
                            }
                            
                            const button = document.createElement("button");
                            button.innerHTML = "Clear Markup";
                            button.className = "btn btn-warning btn-sm";
                            button.onclick = async () => {
                                const fileName = data.fileName;
                                const fileKey = `${pickedCase}_${sanitizeForKey(fileName)}`;
                                const markupKey = fileKey.replace(/\.pdf$/i, "_markup.pdf");

                                console.log('Clearing Markup:', markupKey); 
                                await localforage.removeItem(markupKey); 
                                
                                // Remove extractedSelections from evidence
                                const updatedEvidence = evidence.map(item => {
                                    if (item.fileName === fileName) {
                                        const { extractedSelections, ...rest } = item;
                                        return rest;
                                    }
                                    return item;
                                });
                                setEvidence(updatedEvidence);
                                setCases(prevCases => ({
                                    ...prevCases,
                                    [pickedCase]: {
                                        ...prevCases[pickedCase],
                                        evidence: updatedEvidence
                                    }
                                }));
                                
                                // Refresh PDF viewer if this file is currently being viewed
                                if (pdfFilename === fileName) {
                                    viewPdf(fileName);
                                }
                            };
                            return button;
                        }, 
                        hozAlign: "center", 
                        headerSort: false 
                    },
                    { title: "Error", field: "error", editor: "input", width: 100  },
                    { title: "Personal Statement Given By", field: "personalStatementGivenBy", editor: "input", width: 100  },
                    { title: "Expert Statement Given By", field: "expertStatementGivenBy", editor: "input", width: 100  },
                    { title: "Certified By", field: "certifiedBy", editor: "input", width: 100  },
                    { title: "Reporting Given By", field: "reportingGivenBy", editor: "input", width: 100  },
                    { title: "General Country Conditions", field: "generalCountryConditions", editor: "input", maxWidth: 100  },  
                    { title: "AI Opinion", field: "aiOpinion", editor: "textarea", width: 300  },
                    { title: "File Name", field: "fileName", editor: "input", width: 400  },
                ],
            });
// tableRef.current.on("cellEdited", (cell) => {
            //         console.log('edited', cell);
            //         const updatedEvidence = [...evidence];
            //         const rowIndex = cell.getRow().getPosition();
            //         updatedEvidence[rowIndex] = { ...updatedEvidence[rowIndex], [cell.getField()]: cell.getValue() };
            //         setEvidence(updatedEvidence);
            //     }
            // );
            
            tabulatorInstance.on("cellClick", (e, cell) => {
                console.log('Cell clicked:', cell);
                highlightRowAndColumn(cell);
            });
        } else {
            tabulatorInstance.setData(filteredEvidence); // Update data if Tabulator is already initialized
        }

        return () => {
            // Cleanup Tabulator instance on unmount
            if (tabulatorInstance) {
                tabulatorInstance.destroy();
                tabulatorInstance = null;
            }
        };
    }, [evidence, packetNumber, searchFilter, cases]);

    const saveEvidence = () => {
        const newCases = JSON.parse(JSON.stringify(cases));
        newCases[pickedCase].evidence = evidence;
        setCases(newCases);
    }; 

    const deleteAllEvidence = async () => {
        if (deletingEvidence || !window.confirm('Delete all evidence files and compiled packet PDFs for this case? This action cannot be undone.')) {
            return;
        }
        if (!window.confirm(`Final confirmation: permanently delete all evidence and compiled PDFs across every packet in "${pickedCase}"?`)) {
            return;
        }

        const currentCase = cases[pickedCase];
        const currentEvidence = currentCase.evidence || [];
        const packetKeys = Object.keys(currentCase).filter(key => key.startsWith('evidencePacket_'));
        const evidenceKeyPrefix = `${pickedCase}_`;
        setDeletingEvidence(true);
        closePdfViewer();
        setMarkupFilename(null);

        try {
            await Promise.all(packetKeys.map(key => localforage.removeItem(`compiled_case_${pickedCase}_${key}`)));
            const results = await Promise.allSettled(currentEvidence.map(async ({ fileName, storageKey }) => {
                const fileKey = storageKey?.startsWith(evidenceKeyPrefix)
                    ? storageKey
                    : `${evidenceKeyPrefix}${sanitizeForKey(fileName)}`;
                if (/\.pdf$/i.test(fileKey)) {
                    await localforage.removeItem(fileKey.replace(/\.pdf$/i, '_markup.pdf'));
                }
                await localforage.removeItem(fileKey);
            }));
            const removed = new Set(currentEvidence.filter((_, index) => results[index].status === 'fulfilled'));
            setCases(previous => {
                const selectedCase = previous[pickedCase];
                if (!selectedCase) return previous;
                return {
                    ...previous,
                    [pickedCase]: {
                        ...selectedCase,
                        evidence: (selectedCase.evidence || []).filter(item => !removed.has(item)),
                    },
                };
            });
            if (removed.size === currentEvidence.length) {
                showToast('All evidence deleted.');
            } else {
                showToast('Some evidence files could not be deleted. Retry to remove the remaining files.', { variant: 'danger' });
            }
        } catch (error) {
            console.error('Could not delete evidence:', error);
            showToast('Could not delete evidence. Please try again.', { variant: 'danger' });
        } finally {
            setDeletingEvidence(false);
        }
    };

    const closePdfViewer = () => {
        pdfDocumentRef.current = null;
        setPdfViewerVisible(false);
        setPdfFilename(null);
        setPdfViewerStatus('');
    };

    return (
        <div className="mb-5"> 
            <LoadingModal show={deletingEvidence} title="Deleting evidence" />
            <h1 className="my-4">Evidence Manager</h1>
            <div className="mb-2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <input 
                    type="text" 
                    placeholder="Search by filename or title" 
                    value={searchFilter} 
                    onChange={(e) => setSearchFilter(e.target.value)} 
                    style={{ marginBottom: "10px", padding: "4px", width: "300px" }}
                /> 
            </div>
            <div className="breakoutTable">
                <div className="breakoutTableContainer">
                    <div id="evidence-table"></div> {/* Removed ref */}
                </div>
            </div>
            <div className="mt-3">
                <button type="button" className="btn btn-primary" onClick={saveEvidence}>Save Evidence</button>
                <button type="button" className="btn btn-danger ms-2" onClick={deleteAllEvidence} disabled={deletingEvidence}>Delete All Evidence</button>
                <button 
                    type="button" 
                    className="btn btn-primary ms-2" 
                    onClick={() => setShowUpload(!showUpload)}
                    aria-expanded={showUpload}
                    aria-controls="uploadSection"
                >
                    Upload Evidence
                </button>
                <div className={`collapse mt-3 ${showUpload ? 'show' : ''}`} id="uploadSection">
                    <div className="card card-body">
                        <EvidenceUpload                                 
                            cases={cases}
                            setCases={setCases}
                            pickedCase={pickedCase} 
                        />
                    </div>
                </div>
            </div>
            { pdfViewerVisible && (
                <>
                    <div className="alert alert-info mt-3 d-flex justify-content-between align-items-center" style={{ width: "95%" }}>
                        <span>
                            This viewer uses PDF.js annotation tools. Click <b>Save to CaseTools</b> in the PDF toolbar to replace the stored evidence PDF with the annotated version.
                        </span>
                        <button type="button" className="btn btn-sm btn-outline-secondary ms-3" onClick={closePdfViewer}>Close</button>
                    </div>
                    {pdfViewerStatus && (
                        <div className="text-muted mb-2" style={{ width: "95%" }}>{pdfViewerStatus}</div>
                    )}
                    <iframe
                    key={pdfViewerKey}
                    ref={pdfIframeRef}
                    src={PDFJS_CASE_VIEWER_URL}
                    title={pdfFilename ? `PDF Viewer: ${pdfFilename}` : "PDF Viewer"}
                    style={{ width: "95%", height: "1000px" }}
                    >
                    </iframe>
                </>
            )}

            <style>{`
                .breakoutTable {
                    width: calc(100vw - 16px); 
                    position: relative;
                    left: 50%;
                    margin-left: -50vw; 
                    display: flex;
                    justify-content: center;
                }
                .breakoutTableContainer{ 
                    max-width: 90%;
                    margin: 0 auto; 

                } 
                #evidence-table {  
                    max-width: none;
                    width: "90%";
                    margin: 0 auto; 
                } 
                .highlighted-row {
                    background-color: rgba(245, 245, 220, 0.7) !important;; /* Transparent beige */
                }
                .highlighted-column {
                    background-color: rgba(245, 245, 220, 0.7) !important;; /* Transparent beige */
                }
            `}
            </style>
        </div>
    );
};


export default EvidenceTable;
