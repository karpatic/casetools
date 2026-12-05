This is a website for Lawyers to perform dedicated actions with their pdfs for work.

The site is built using a client-side runtime bundler `rsc/transpile.js` which can handle JSX.

The site is served using an index.html page which contains nothing more than

1. An Import Map: ["react", "react-dom", "marked", "tesseract", "pdf-lib", "tabulator-tables", "bootstrap", "localforage"]
2. An App.jsx entry point which can use the import map.

### Release asset versions

Before committing changes to the site, run `npm run release:prepare` and commit any changes to `docs/index.html` and `docs/pdfjs-case-viewer.html` with the source changes. The command derives a version from the site code and uses it for local JavaScript requests and the embedded PDF viewer. `npm test` checks that the release version matches the source. Browsers pick up the new asset URLs when they receive the updated homepage.

### File Structure

The project file structure is organized as follows:

```
/home/carlos/Documents/GitHub/casetools/
├── docs/
│   ├── components/
│   │   ├── case/
│   │   │   └── basics.jsx
│   │   │   └── chatbot.jsx
│   │   ├── evidence/
│   │   │   ├── packets.jsx
│   │   │   └── upload.jsx
│   │   │   └── table.jsx
│   │   └── App.jsx
├── notes/
│   └── about.md
├── index.html
└── rsc/
    └── transpile.js
```


### Cases Object Schema

The `cases` object is a collection of case data, where each key is a case name and the value is an object containing the case details. The schema for each case object is as follows:

```json
{
  "caseName": {
    "basics": {
      "caseFacts": "string",
      "attorney": {
        "attorney_name": "string",
        "address": "string",
        "city": "string",
        "phone": "string",
        "email": "string",
        "eoir_id": "string",
        "case_type": "string"
      },
      "cover": {
        "cover_department": "string",
        "cover_division": "string",
        "cover_name": "string",
        "cover_location": "string"
      },
      "certificate": {
        "certificate_department": "string",
        "certificate_division": "string",
        "certificate_name": "string",
        "certificate_location_address": "string",
        "certificate_location_linetwo": "string",
        "certificate_location_statezip": "string"
      },
      "respondents": [
        {
          "full_name": "string",
          "file_numbers": ["string"],
          "status": "string"
        }
      ],
      "judge": {
        "judge_name": "string",
        "hearing_date": "string",
        "hearing_time": "string"
      }
    },
    "evidence": [
      {
        "fileName": "string",
        "storageKey": "string",
        "evidencePacket": "number"
      }
    ],
    "evidencePacket_1": {
      "startPage": "string",
      "startLetter": "string",
      "sortInstructions": "string",
      "titleInstructions": "string",
      "packetTitle": "string",
      "compiled": {
        "packets": ["string"],
        "certPath": "string"
      }
    }
  }
}
```

### Evidence File

Uploaded Evidence Files are stored in localForage using their casename_filename as an identifier for retrieval. 
Raw File IndexDb Key = pickedCase + cases[pickedCase][evidence][selectedEvidencesIndex]['fileName']

The cases[pickedCase].evidence is an object array where each object maps to each saved file and its associated metadata.  

The `upload.jsx` component handles the uploading of evidence files. Users can select individual files or entire folders for upload. The selected files are displayed in a list, and users can remove files from this list before uploading. 
 

### Evidence Table

Displays the evidence metadata in a table with buttons to view evidence, and update/ delete evidence.

### Markup

Markup is represented in two places: the annotated PDF bytes and the evidence metadata. The evidence metadata field `extractedSelections` stores highlighted quote data such as `text`, `page`, coordinates, and usually `bbox`, so the chatbot and table controls know what has already been approved for markup.

Without the AI service, users open a PDF from the evidence table in the PDF.js viewer and use PDF.js annotation tools directly. Clicking `Save to CaseTools` serializes the PDF.js annotations with `pdfDocument.saveDocument()`, overwrites the original evidence PDF in localForage, removes any stale `_markup.pdf` sidecar, and attempts to extract highlighted text back into `extractedSelections`.

With the AI service, the chatbot OCRs the evidence PDF and asks the model to return markup selections. `markupDocument()` converts those OCR-space selections into PDF.js Highlight annotations with `QuadPoints`, saves them as a `_markup.pdf` sidecar, and the viewer prefers that sidecar when opening the evidence. Upload and import paths also try to read existing PDF highlight annotations and store the highlighted text as `extractedSelections`.

The compiler does not recreate markup. `createPacket.js` first uses the `_markup.pdf` sidecar when present, otherwise it uses the original evidence PDF. If `fitToSameDimensions` is enabled, `fitToLetter.js` scales pages and annotations together before page numbering and packet merge, so saved PDF.js highlights remain visible in compiled packets.

### Packet PDF Compiler

Packet cover, certificate, and table-of-contents PDFs compile with browser pdfTeX by default. The hosted Pandoc server remains available as an explicit emergency mode for a page load with `?pdftex=pandoc`; the legacy query keys `casetools-pdftex` and `casetoolsPdfTeX` also accept `pandoc`, `server`, or `pandoc-server`.

The browser runtime is deliberately bounded: CaseTools vendors the three `docs/rsc/swiftlatex/` engine assets, `docs/rsc/texlive/pdftex/10/swiftlatexpdftex.fmt`, and only the TeX files listed in `docs/rsc/texlive/casetools-pdftex-manifest.json`, pinned to TeXBrain commit `57b6a32b4d33cf94deb0b1c9260bb991df86cb86`. A separate development package fallback is disabled by default and can be enabled through query keys `casetools-pdftex-dev-packages`, `casetoolsPdfTeXDevPackages`, or `pdftexDevPackages`, or through `localStorage["casetools.experimentalBrowserPdfTeX.devPackageFallback"]`; it fetches missing files from the pinned static mirror recorded in the manifest.

When browser pdfTeX fails, CaseTools records `window.__casetoolsLastBrowserPdfTeXError`, emits `casetools:pdftex-error`, logs missing/requested file diagnostics, and stops packet compilation without contacting the Pandoc server.


### Libraries and Dependencies
- React: The primary library for building the user interface.
- localforage: For storing and retrieving data from IndexedDB.
- pdf-lib: For handling PDF operations.
- Tabulator: For rendering and managing tables.
- Bootstrap: For styling and UI components.
- Tesseract: For OCR (Optical Character Recognition) capabilities (used in a sample component).
