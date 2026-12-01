
require("dotenv").config();

const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const {
  extractPDF,
  extractFinancialData
} = require("./services/pdfService");

const nexus = require("./services/nexusService");

const app = express();

const PORT = process.env.PORT || 3000;

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const DISCLAIMER =
  "Document readiness only. No loan approval, rejection or eligibility decision. Human verification is required.";

/* =========================================
   APPLICATION DIRECTORIES
========================================= */

const dataDir = path.join(__dirname, "data");

const uploadDir = path.join(__dirname, "uploads");

const statePath = path.join(
  dataDir,
  "app-state.json"
);

const checklistPath = path.join(
  dataDir,
  "lender-checklist.json"
);

fs.mkdirSync(dataDir, {
  recursive: true
});

fs.mkdirSync(uploadDir, {
  recursive: true
});

/* =========================================
   EXPRESS CONFIGURATION
========================================= */

app.disable("x-powered-by");

app.use(express.json({
  limit: "100kb"
}));

app.use((req, res, next) => {

  res.setHeader(
    "X-Content-Type-Options",
    "nosniff"
  );

  res.setHeader(
    "X-Frame-Options",
    "DENY"
  );

  res.setHeader(
    "Referrer-Policy",
    "no-referrer"
  );

  if (req.path.startsWith("/api/")) {

    res.setHeader(
      "Cache-Control",
      "no-store"
    );
  }

  next();
});

app.use(
  express.static(
    path.join(__dirname, "public")
  )
);

/* =========================================
   DOCUMENT TYPES
========================================= */

const documentTypes = {

  gst: "GST Return Summary",

  bank: "Bank Statements",

  itr: "Income Tax Returns",

  udyam: "Udyam Registration"
};

function validDocumentType(type) {

  return Object.prototype.hasOwnProperty.call(
    documentTypes,
    type
  );
}

/* =========================================
   CONFIGURABLE LENDER CHECKLIST
========================================= */

function loadChecklist() {

  const config = JSON.parse(
    fs.readFileSync(
      checklistPath,
      "utf8"
    )
  );

  if (
    !Array.isArray(config.requiredDocuments) ||
    !config.requiredDocuments.length
  ) {

    throw new Error(
      "Invalid lender-checklist.json configuration."
    );
  }

  const ids = new Set();

  for (const item of config.requiredDocuments) {

    if (
      !validDocumentType(item.id) ||
      ids.has(item.id)
    ) {

      throw new Error(
        "Invalid or duplicate checklist document type."
      );
    }

    ids.add(item.id);

    for (const field of [
      "requiredMonths",
      "requiredYears"
    ]) {

      if (
        item[field] != null &&
        (
          !Number.isInteger(item[field]) ||
          item[field] < 0
        )
      ) {

        throw new Error(
          `Invalid checklist value: ${field}`
        );
      }
    }
  }

  const threshold =
    config.turnoverThreshold ?? 0.2;

  if (
    typeof threshold !== "number" ||
    !Number.isFinite(threshold) ||
    threshold < 0 ||
    threshold > 1
  ) {

    throw new Error(
      "turnoverThreshold must be between 0 and 1."
    );
  }

  return {

    lender:
      config.lender ||
      "Demo Small Business Lender",

    requiredDocuments:
      config.requiredDocuments,

    turnoverThreshold:
      threshold
  };
}

const checklist = loadChecklist();

/* =========================================
   PERSISTENT APPLICATION STATE
========================================= */

function defaultState() {

  return {

    documents: [],

    reviews: [],

    business: null,

    descriptions: [],

    comparison: null
  };
}

function loadState() {

  if (!fs.existsSync(statePath)) {

    return defaultState();
  }

  try {

    const saved = JSON.parse(
      fs.readFileSync(
        statePath,
        "utf8"
      )
    );

    return {

      documents:
        Array.isArray(saved.documents)
          ? saved.documents
          : [],

      reviews:
        Array.isArray(saved.reviews)
          ? saved.reviews
          : [],

      business:
        saved.business || null,

      descriptions:
        Array.isArray(saved.descriptions)
          ? saved.descriptions
          : [],

      comparison:
        saved.comparison || null
    };

  } catch (error) {

    console.error(
      "Application state could not be loaded:",
      error.message
    );

    throw new Error(
      "app-state.json is invalid. Restore or repair it before starting the server."
    );
  }
}

let state = loadState();

function saveState() {

  const temporary =
    statePath + ".tmp";

  fs.writeFileSync(

    temporary,

    JSON.stringify(
      state,
      null,
      2
    )
  );

  fs.renameSync(
    temporary,
    statePath
  );
}

/*
  Restore the previous in-memory state
  if saving a change fails.
*/

function updateState(change) {

  const previous = JSON.parse(
    JSON.stringify(state)
  );

  try {

    change(state);

    saveState();

  } catch (error) {

    state = previous;

    throw error;
  }
}

/* =========================================
   FILE UPLOAD CONFIGURATION
========================================= */

const documentFormats = {

  ".pdf": [
    "application/pdf"
  ],

  ".png": [
    "image/png"
  ],

  ".jpg": [
    "image/jpeg"
  ],

  ".jpeg": [
    "image/jpeg"
  ]
};

const audioFormats = {

  ".mp3": [
    "audio/mpeg",
    "audio/mp3"
  ],

  ".wav": [
    "audio/wav",
    "audio/x-wav",
    "audio/wave",
    "audio/vnd.wave"
  ]
};

const storage = multer.diskStorage({

  destination: uploadDir,

  filename: (req, file, cb) => {

    const extension = path.extname(
      file.originalname
    ).toLowerCase();

    cb(

      null,

      crypto.randomUUID() + extension
    );
  }
});

function createUploader(formats) {

  return multer({

    storage,

    limits: {

      fileSize: MAX_FILE_SIZE,

      files: 1,

      fields: 5,

      fieldSize: 4096
    },

    fileFilter: (req, file, cb) => {

      const extension = path.extname(
        file.originalname
      ).toLowerCase();

      const allowedMimes =
        formats[extension];

      if (
        !Array.isArray(allowedMimes) ||
        !allowedMimes.includes(file.mimetype)
      ) {

        return cb(
          new Error(
            "Unsupported file type or MIME type."
          )
        );
      }

      cb(null, true);
    }
  });
}

const documentUpload =
  createUploader(documentFormats);

const audioUpload =
  createUploader(audioFormats);

/* =========================================
   FILE SIGNATURE VALIDATION
========================================= */

function magicValid(buffer, extension) {

  if (
    !Buffer.isBuffer(buffer) ||
    !buffer.length
  ) {

    return false;
  }

  if (extension === ".pdf") {

    return buffer
      .subarray(0, 1024)
      .toString("latin1")
      .includes("%PDF-");
  }

  if (extension === ".png") {

    return buffer
      .subarray(0, 8)
      .equals(
        Buffer.from(
          "89504e470d0a1a0a",
          "hex"
        )
      );
  }

  if (
    extension === ".jpg" ||
    extension === ".jpeg"
  ) {

    return buffer
      .subarray(0, 3)
      .equals(
        Buffer.from(
          "ffd8ff",
          "hex"
        )
      );
  }

  if (extension === ".mp3") {

    return (

      buffer.subarray(0, 3)
        .toString() === "ID3"

      ||

      (
        buffer.length >= 2 &&
        buffer[0] === 255 &&
        (buffer[1] & 224) === 224
      )
    );
  }

  if (extension === ".wav") {

    return (

      buffer.subarray(0, 4)
        .toString() === "RIFF"

      &&

      buffer.subarray(8, 12)
        .toString() === "WAVE"
    );
  }

  return false;
}

function removeTemporaryFile(file) {

  if (!file?.path) return;

  try {

    if (fs.existsSync(file.path)) {

      fs.unlinkSync(file.path);
    }

  } catch (error) {

    console.error(
      "Temporary file cleanup failed:",
      error.message
    );
  }
}

function fileHash(buffer) {

  return crypto
    .createHash("sha256")
    .update(buffer)
    .digest("hex");
}

/* =========================================
   COMMON VALIDATION HELPERS
========================================= */

function validNumber(value) {

  return (

    typeof value === "number" &&

    Number.isFinite(value)
  );
}

function safeNumber(value) {

  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {

    return null;
  }

  if (
    typeof value !== "number" &&
    typeof value !== "string"
  ) {

    return null;
  }

  const cleaned = String(value)
    .replace(/[₹,\s]/g, "")
    .trim();

  if (!/^\d+(\.\d+)?$/.test(cleaned)) {

    return null;
  }

  const number = Number(cleaned);

  return (

    Number.isFinite(number) &&
    number >= 0

  ) ? number : null;
}

function safeInteger(value) {

  const number = safeNumber(value);

  return (

    number !== null &&
    Number.isInteger(number)

  ) ? number : null;
}

function normalizeYear(value) {

  const text = String(value || "")

    .replace(/financial year/gi, "")

    .replace(/\bFY\b/gi, "")

    .replace(/\s/g, "")

    .replace(/[–—/]/g, "-");

  const match = text.match(
    /^(\d{4})-(\d{2}|\d{4})$/
  );

  if (!match) return "";

  const start = Number(match[1]);

  let end = Number(match[2]);

  if (match[2].length === 2) {

    end =
      Math.floor(start / 100) * 100 +
      end;

    if (end < start) {
      end += 100;
    }
  }

  if (end !== start + 1) {

    return "";
  }

  return `${start}-${end}`;
}

function cleanExtracted(raw = {}) {

  return {

    annualTurnover:
      safeNumber(raw.annualTurnover),

    annualBankCredits:
      safeNumber(raw.annualBankCredits),

    financialYear:
      normalizeYear(raw.financialYear) ||
      null,

    monthsCovered:
      safeInteger(
        raw.monthsCovered ??
        raw.statementMonths
      ),

    yearsCovered:
      safeInteger(
        raw.yearsCovered ??
        raw.itrYears
      ),

    businessName:
      typeof raw.businessName === "string"

        ? raw.businessName.slice(0, 120)

        : null,

    notes:
      typeof raw.notes === "string"

        ? raw.notes.slice(0, 500)

        : ""
  };
}

/* =========================================
   DOCUMENT AND REVIEW HELPERS
========================================= */

function latestDocument(type) {

  return [...state.documents]

    .reverse()

    .find(doc => doc.type === type);
}

function latestReview(fileId) {

  return [...state.reviews]

    .reverse()

    .find(
      review => review.fileId === fileId
    );
}

function findDocument(fileId, type) {

  return state.documents.find(
    doc =>

      doc.fileId === fileId &&

      (!type || doc.type === type)
  );
}

function safeDocument(doc) {

  return {

    fileId: doc.fileId,

    originalName: doc.originalName,

    type: doc.type,

    typeName:
      documentTypes[doc.type] ||
      doc.type,

    pages: doc.pages ?? null,

    modality:
      doc.modality || "pdf",

    extracted:
      doc.extracted || {},

    uploadedAt:
      doc.uploadedAt,

    review:
      latestReview(doc.fileId) ||
      null
  };
}

/* =========================================
   FINANCIAL COMPARISON ENGINE
========================================= */

function compareFinancials(
  gstDoc,
  bankDoc
) {

  const thresholdPercent =
    checklist.turnoverThreshold * 100;

  const base = {

    gstFileId:
      gstDoc?.fileId || null,

    bankFileId:
      bankDoc?.fileId || null,

    gstTurnover: null,

    bankCredits: null,

    financialYear: null,

    differencePercent: null,

    thresholdPercent,

    evidence: [],

    humanReviewRequired: true,

    loanDecision: null
  };

  if (!gstDoc || !bankDoc) {

    return {

      ...base,

      status: "Needs Review",

      reason:
        "Both GST and Bank documents are required."
    };
  }

  const gstTurnover =
    safeNumber(
      gstDoc.extracted?.annualTurnover
    );

  const bankCredits =
    safeNumber(
      bankDoc.extracted?.annualBankCredits
    );

  const gstYear =
    normalizeYear(
      gstDoc.extracted?.financialYear
    );

  const bankYear =
    normalizeYear(
      bankDoc.extracted?.financialYear
    );

  base.gstTurnover = gstTurnover;

  base.bankCredits = bankCredits;

  base.evidence = [

    gstDoc.originalName,

    bankDoc.originalName
  ];

  base.financialYear =

    gstYear && gstYear === bankYear

      ? gstYear

      : null;

  if (

    !validNumber(gstTurnover) ||

    !validNumber(bankCredits) ||

    gstTurnover <= 0 ||

    bankCredits < 0

  ) {

    return {

      ...base,

      status: "Needs Review",

      reason:
        "Valid financial amounts could not be extracted. Manual verification is required."
    };
  }

  if (
    !gstYear ||
    !bankYear ||
    gstYear !== bankYear
  ) {

    return {

      ...base,

      status: "Needs Review",

      reason:
        "Financial years are missing or do not match."
    };
  }

  const differencePercent =

    Math.abs(
      gstTurnover - bankCredits
    )

    / gstTurnover * 100;

  if (!Number.isFinite(differencePercent)) {

    return {

      ...base,

      status: "Needs Review",

      reason:
        "Financial difference could not be calculated."
    };
  }

  const inconsistent =

    differencePercent >
    thresholdPercent;

  return {

    ...base,

    differencePercent:
      Number(
        differencePercent.toFixed(2)
      ),

    status:

      inconsistent

        ? "Inconsistent"

        : "Needs Review",

    reason:

      inconsistent

        ? `Difference exceeds the configured ${thresholdPercent}% threshold. Supporting evidence and clarification are required.`

        : "Difference is within the configured threshold. Officer verification is still required."
  };
}

/* =========================================
   SAVED COMPARISON RESULT
========================================= */

function getSavedComparison() {

  if (state.comparison) {

    const gstDoc = findDocument(

      state.comparison.gstFileId,

      "gst"
    );

    const bankDoc = findDocument(

      state.comparison.bankFileId,

      "bank"
    );

    if (gstDoc && bankDoc) {

      return {

        ...compareFinancials(
          gstDoc,
          bankDoc
        ),

        comparedAt:
          state.comparison.comparedAt
      };
    }
  }

  return compareFinancials(

    latestDocument("gst"),

    latestDocument("bank")
  );
}

/* =========================================
   AUTOMATIC DOCUMENT ASSESSMENT
========================================= */

function documentAssessment(
  requirement,
  business,
  comparison
) {

  const type = requirement.id;

  const doc = latestDocument(type);

  const result = {

    id: type,

    name:

      requirement.name ||

      documentTypes[type],

    status: "Missing",

    reason: "Document not uploaded.",

    evidence: [],

    fileId:
      doc?.fileId || null
  };

  if (!doc) return result;

  result.evidence = [
    doc.originalName
  ];

  const review =
    latestReview(doc.fileId);

  const extracted =
    cleanExtracted(doc.extracted || {});

  if (
    review?.status === "Needs Correction"
  ) {

    result.status = "Needs Review";

    result.reason =

      "Officer requested correction: " +

      (
        review.comments ||
        "Review the document."
      );

    return result;
  }

  const issues = [];

  /* GST VALIDATION */

  if (type === "gst") {

    if (
      !validNumber(extracted.annualTurnover)
    ) {

      issues.push(
        "GST turnover could not be extracted"
      );
    }

    if (!extracted.financialYear) {

      issues.push(
        "Financial year could not be identified"
      );
    }
  }

  /* BANK VALIDATION */

  if (type === "bank") {

    const needed =
      requirement.requiredMonths ?? 12;

    const months =
      extracted.monthsCovered;

    if (months === null) {

      issues.push(

        "Statement coverage could not be verified" +

        (
          business?.bankMonths != null

            ? `; owner reported ${business.bankMonths} months`

            : ""
        )
      );

    } else if (months < needed) {

      issues.push(
        `${months} of ${needed} required months available`
      );
    }

    if (
      !validNumber(extracted.annualBankCredits)
    ) {

      issues.push(
        "Bank credits could not be extracted"
      );
    }

    if (!extracted.financialYear) {

      issues.push(
        "Financial year could not be identified"
      );
    }
  }

  /* ITR VALIDATION */

  if (type === "itr") {

    const needed =
      requirement.requiredYears ?? 2;

    const years =
      extracted.yearsCovered;

    if (years === null) {

      issues.push(

        "ITR coverage could not be verified" +

        (
          business?.itrYears != null

            ? `; owner reported ${business.itrYears} years`

            : ""
        )
      );

    } else if (years < needed) {

      issues.push(
        `${years} of ${needed} required years available`
      );
    }
  }

  /* FINANCIAL CONSISTENCY */

  if (
    type === "gst" ||
    type === "bank"
  ) {

    const comparisonApplies =

      type === "gst"

        ? comparison?.gstFileId === doc.fileId

        : comparison?.bankFileId === doc.fileId;

    if (
      comparisonApplies &&
      comparison.status === "Inconsistent"
    ) {

      result.status = "Inconsistent";

      result.reason =
        "GST and bank figures require clarification.";

      result.evidence = [

        ...new Set([

          ...result.evidence,

          ...comparison.evidence
        ])
      ];

      return result;
    }
  }

  /* DOCUMENT COMPLETENESS */

  if (issues.length) {

    result.status = "Needs Review";

    result.reason =
      issues.join("; ") + ".";

    return result;
  }

  /* HUMAN VERIFICATION */

  if (review?.status === "Verified") {

    result.status = "Present";

    result.reason =
      "Document marked verified by the loan officer.";

  } else {

    result.status = "Needs Review";

    result.reason =
      "Document uploaded; awaiting officer verification.";
  }

  return result;
}

/* =========================================
   BUILD COMPLETE DASHBOARD
========================================= */

function buildDashboard() {

  const comparison =
    getSavedComparison();

  /*
    Readiness always assesses the latest
    uploaded documents.

    A historical comparison remains visible
    without replacing current readiness checks.
  */

  const latestComparison =
    compareFinancials(

      latestDocument("gst"),

      latestDocument("bank")
    );

  const report =
    checklist.requiredDocuments.map(

      requirement =>

        documentAssessment(

          requirement,

          state.business,

          latestComparison
        )
    );

  const verified = report.filter(

    item => item.status === "Present"

  ).length;

  const uploaded = report.filter(

    item => item.fileId !== null

  ).length;

  const missing = report.filter(

    item => item.status === "Missing"

  ).length;

  const needsReview = report.filter(

    item => [

      "Needs Review",

      "Inconsistent"

    ].includes(item.status)

  ).length;

  return {

    business:
      state.business,

    lender:
      checklist.lender,

    checklist:
      checklist.requiredDocuments,

    report,

    comparison,

    latestComparison,

    documents:

      state.documents

        .map(safeDocument)

        .reverse(),

    reviews:

      [...state.reviews].reverse(),

    descriptions:

      [...state.descriptions].reverse(),

    stats: {

      totalRequired:
        report.length,

      uploaded,

      verified,

      missing,

      needsReview,

      progress:

        Math.round(

          verified /

          Math.max(report.length, 1)

          * 100
        )
    },

    disclaimer: DISCLAIMER
  };
}

/* =========================================
   API: HEALTH CHECK
========================================= */

app.get("/api/health", (req, res) => {

  res.json({

    status: "OK",

    application: "CREDITEXPLAIN",

    server: "Running",

    mode: "Synthetic document demonstration",

    timestamp:
      new Date().toISOString()
  });
});

/* =========================================
   API: DASHBOARD
========================================= */

app.get("/api/dashboard", (req, res) => {

  res.json(
    buildDashboard()
  );
});

/* =========================================
   API: LENDER CHECKLIST
========================================= */

app.get("/api/checklist", (req, res) => {

  res.json({

    lender:
      checklist.lender,

    requiredDocuments:
      checklist.requiredDocuments,

    turnoverThreshold:
      checklist.turnoverThreshold
  });
});

/* =========================================
   API: BUSINESS PROFILE
========================================= */

app.post("/api/analyze", (req, res) => {

  const {

    businessName,

    businessType,

    loanAmount,

    bankMonths,

    itrYears,

    gstAvailable,

    udyamAvailable

  } = req.body || {};

  if (

    typeof businessName !== "string" ||

    !businessName.trim() ||

    businessName.trim().length > 120

  ) {

    return res.status(400).json({

      error:
        "Enter a valid business name of up to 120 characters."
    });
  }

  const amount =
    safeNumber(loanAmount);

  const months =
    safeInteger(bankMonths);

  const years =
    safeInteger(itrYears);

  if (

    amount === null ||

    amount <= 0 ||

    months === null ||

    months > 120 ||

    years === null ||

    years > 20

  ) {

    return res.status(400).json({

      error:
        "Enter valid loan amount, bank statement months and ITR years."
    });
  }

  updateState(current => {

    current.business = {

      businessName:
        businessName.trim(),

      businessType:
        String(
          businessType ||
          "Proprietorship"
        ).slice(0, 80),

      loanAmount:
        amount,

      bankMonths:
        months,

      itrYears:
        years,

      gstAvailable:
        gstAvailable === true,

      udyamAvailable:
        udyamAvailable === true
    };
  });

  res.json(
    buildDashboard()
  );
});

/* =========================================
   API: PDF AND IMAGE DOCUMENT UPLOAD
========================================= */

app.post(

  "/api/upload",

  documentUpload.single("document"),

  async (req, res) => {

    if (!req.file) {

      return res.status(400).json({

        error:
          "Select a valid PDF, JPG, JPEG or PNG document."
      });
    }

    try {

      const type =
        req.body.documentType;

      if (!validDocumentType(type)) {

        return res.status(400).json({

          error:
            "Select a valid document type."
        });
      }

      const extension =
        path.extname(
          req.file.filename
        ).toLowerCase();

      const buffer =
        fs.readFileSync(req.file.path);

      if (!magicValid(buffer, extension)) {

        return res.status(400).json({

          error:
            "Invalid file signature. Upload a genuine PDF or image."
        });
      }

      /* DUPLICATE DETECTION */

      const hash =
        fileHash(buffer);

      const duplicate =
        state.documents.find(

          doc =>

            doc.hash === hash &&

            doc.type === type
        );

      if (duplicate) {

        return res.status(409).json({

          error:

            "This document has already been uploaded as " +

            documentTypes[type] +

            ".",

          duplicate: true,

          document:
            safeDocument(duplicate)
        });
      }

      const modality =

        extension === ".pdf"

          ? "pdf"

          : "image";

      let extracted;

      let pages = null;

      /* PDF EXTRACTION */

      if (modality === "pdf") {

        const pdf = await extractPDF(
          req.file.path
        );

        if (
          typeof pdf?.text !== "string" ||
          !pdf.text.trim()
        ) {

          return res.status(422).json({

            error:
              "This PDF has no selectable text. Upload a JPG or PNG image for image extraction."
          });
        }

        pages =
          pdf.pages ?? null;

        extracted = cleanExtracted(

          extractFinancialData(pdf.text)
        );
      }

      /* NEXUS IMAGE EXTRACTION */

      else {

        if (
          typeof nexus.extractImage !== "function"
        ) {

          throw new Error(
            "Nexus image extraction is not configured."
          );
        }

        const result =
          await nexus.extractImage(

            req.file.path,

            req.file.mimetype,

            type
          );

        if (
          !result ||
          typeof result !== "object"
        ) {

          throw new Error(
            "Image extraction returned invalid data."
          );
        }

        extracted =
          cleanExtracted(result);
      }

      /* CHECK AGAIN AFTER ASYNC EXTRACTION */

      if (

        state.documents.some(

          doc =>

            doc.hash === hash &&

            doc.type === type
        )
      ) {

        return res.status(409).json({

          error:
            "This document has already been uploaded."
        });
      }

      const document = {

        fileId:
          req.file.filename,

        hash,

        originalName:

          path.basename(

            req.file.originalname

          ).slice(0, 180),

        type,

        pages,

        modality,

        extracted,

        uploadedAt:
          new Date().toISOString()
      };

      updateState(current => {

        current.documents.push(document);

        /*
          New financial evidence invalidates
          the previously selected comparison.
        */

        if (
          type === "gst" ||
          type === "bank"
        ) {

          current.comparison = null;
        }
      });

      res.json({

        message:
          "Document uploaded and analyzed successfully.",

        document:
          safeDocument(document),

        dashboard:
          buildDashboard()
      });

    } catch (error) {

      console.error(
        "Document upload error:",
        error.message
      );

      res.status(502).json({

        error:

          "Document extraction or saving failed. " +

          "Check the file format and server configuration."
      });

    } finally {

      removeTemporaryFile(req.file);
    }
  }
);

/* =========================================
   API: AUDIO TRANSCRIPTION
========================================= */

app.post(

  "/api/audio",

  audioUpload.single("audio"),

  async (req, res) => {

    if (!req.file) {

      return res.status(400).json({

        error:
          "Select an MP3 or WAV audio file."
      });
    }

    try {

      const extension =
        path.extname(
          req.file.filename
        ).toLowerCase();

      const buffer =
        fs.readFileSync(req.file.path);

      if (!magicValid(buffer, extension)) {

        return res.status(400).json({

          error:
            "Invalid audio file signature."
        });
      }

      if (
        typeof nexus.transcribeAudio !== "function"
      ) {

        throw new Error(
          "Nexus transcription is not configured."
        );
      }

      const result =
        await nexus.transcribeAudio(

          req.file.path,

          req.file.mimetype
        );

      const transcript =

        typeof result === "string"

          ? result

          : result?.transcript;

      if (

        typeof transcript !== "string" ||

        !transcript.trim()

      ) {

        throw new Error(
          "No transcript returned."
        );
      }

      const description = {

        id:
          crypto.randomUUID(),

        transcript:
          transcript.trim().slice(0, 5000),

        originalName:

          path.basename(

            req.file.originalname

          ).slice(0, 180),

        uploadedAt:
          new Date().toISOString()
      };

      updateState(current => {

        current.descriptions.push(
          description
        );
      });

      res.json({

        message:
          "Audio transcription completed.",

        description,

        dashboard:
          buildDashboard()
      });

    } catch (error) {

      console.error(
        "Audio transcription error:",
        error.message
      );

      res.status(502).json({

        error:

          "Audio transcription failed. " +

          "Check Nexus authentication, model configuration and audio format."
      });

    } finally {

      removeTemporaryFile(req.file);
    }
  }
);

/* =========================================
   API: FINANCIAL COMPARISON
========================================= */

app.post(

  "/api/compare-financials",

  (req, res) => {

    const {

      gstFileId,

      bankFileId

    } = req.body || {};

    if (

      typeof gstFileId !== "string" ||

      typeof bankFileId !== "string" ||

      gstFileId === bankFileId

    ) {

      return res.status(400).json({

        error:
          "Select two valid financial documents."
      });
    }

    const gstDoc =
      findDocument(gstFileId, "gst");

    const bankDoc =
      findDocument(bankFileId, "bank");

    if (!gstDoc || !bankDoc) {

      return res.status(400).json({

        error:
          "Select uploaded GST and Bank documents."
      });
    }

    const comparedAt =
      new Date().toISOString();

    const result = {

      ...compareFinancials(
        gstDoc,
        bankDoc
      ),

      comparedAt
    };

    updateState(current => {

      current.comparison = {

        gstFileId,

        bankFileId,

        comparedAt
      };
    });

    res.json({

      ...result,

      comparison: result,

      dashboard:
        buildDashboard()
    });
  }
);


/* =========================================
   API: ALL DOCUMENT COMPARISON
========================================= */

app.post("/api/compare-all-documents", (req, res) => {

  const {
    gstFileId,
    bankFileId,
    itrFileId,
    udyamFileId
  } = req.body || {};

  const gstDoc = findDocument(gstFileId, "gst");
  const bankDoc = findDocument(bankFileId, "bank");
  const itrDoc = findDocument(itrFileId, "itr");
  const udyamDoc = findDocument(udyamFileId, "udyam");

  if (!gstDoc || !bankDoc || !itrDoc || !udyamDoc) {
    return res.status(400).json({
      error: "Please select all four uploaded documents."
    });
  }

  const gst = cleanExtracted(gstDoc.extracted || {});
  const bank = cleanExtracted(bankDoc.extracted || {});
  const itr = cleanExtracted(itrDoc.extracted || {});
  const udyam = cleanExtracted(udyamDoc.extracted || {});

  const results = [];

  /* 1. GST VS BANK COMPARISON */

  const financial = compareFinancials(gstDoc, bankDoc);

  results.push({
    check: "GST vs Bank Consistency",
    status: financial.status,
    reason: financial.reason,
    differencePercent: financial.differencePercent,
    evidence: financial.evidence
  });

  /* 2. BANK STATEMENT COVERAGE */

  const requiredMonths =
    checklist.requiredDocuments.find(
      item => item.id === "bank"
    )?.requiredMonths ?? 12;

  results.push({
    check: "Bank Statement Coverage",

    status: bank.monthsCovered === null
      ? "Needs Review"
      : bank.monthsCovered >= requiredMonths
        ? "Present"
        : "Needs Review",

    reason: bank.monthsCovered === null
      ? "Bank statement coverage could not be extracted."
      : `${bank.monthsCovered} of ${requiredMonths} required months available.`,

    evidence: [bankDoc.originalName]
  });

  /* 3. ITR COVERAGE CHECK */

  const requiredYears =
    checklist.requiredDocuments.find(
      item => item.id === "itr"
    )?.requiredYears ?? 2;

  results.push({
    check: "ITR Coverage",

    status: itr.yearsCovered === null
      ? "Needs Review"
      : itr.yearsCovered >= requiredYears
        ? "Present"
        : "Needs Review",

    reason: itr.yearsCovered === null
      ? "ITR coverage could not be extracted."
      : `${itr.yearsCovered} of ${requiredYears} required years available.`,

    evidence: [itrDoc.originalName]
  });

  /* 4. GST VS ITR TURNOVER */

  let itrDifference = null;
  let itrStatus = "Needs Review";
  let itrReason =
    "Comparable annual turnover or financial year is missing.";

  if (
    gst.annualTurnover !== null &&
    gst.annualTurnover > 0 &&
    itr.annualTurnover !== null &&
    gst.financialYear &&
    gst.financialYear === itr.financialYear
  ) {

    const difference =
      Math.abs(
        gst.annualTurnover - itr.annualTurnover
      ) / gst.annualTurnover * 100;

    if (Number.isFinite(difference)) {

      itrDifference = Number(difference.toFixed(2));

      const threshold =
        checklist.turnoverThreshold * 100;

      itrStatus = difference > threshold
        ? "Inconsistent"
        : "Needs Review";

      itrReason = difference > threshold
        ? "GST and ITR turnover difference requires clarification."
        : "Difference is within the demo threshold. Officer verification is required.";
    }
  }

  results.push({
    check: "GST vs ITR Turnover",
    status: itrStatus,
    reason: itrReason,
    differencePercent: itrDifference,
    evidence: [
      gstDoc.originalName,
      itrDoc.originalName
    ]
  });

  /* 5. BUSINESS NAME CONSISTENCY */

  function normalizeBusinessName(name) {

    return String(name || "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  const names = [
    gst.businessName,
    bank.businessName,
    itr.businessName,
    udyam.businessName
  ].map(normalizeBusinessName);

  const availableNames = names.filter(Boolean);

  const namesMatch =
    availableNames.length === 4 &&
    new Set(availableNames).size === 1;

  results.push({
    check: "Business Name Consistency",

    status: availableNames.length < 4
      ? "Needs Review"
      : namesMatch
        ? "Present"
        : "Inconsistent",

    reason: availableNames.length < 4
      ? "Business name is missing from one or more documents."
      : namesMatch
        ? "Business names match across all four documents."
        : "Business names differ. Manual clarification is required.",

    evidence: [
      gstDoc.originalName,
      bankDoc.originalName,
      itrDoc.originalName,
      udyamDoc.originalName
    ]
  });

  /* 6. UDYAM BUSINESS PROFILE CHECK */

  const profileName = normalizeBusinessName(
    state.business?.businessName
  );

  const udyamName = normalizeBusinessName(
    udyam.businessName
  );

  const udyamMatch =
    Boolean(profileName && udyamName) &&
    profileName === udyamName;

  results.push({
    check: "Udyam Business Profile Consistency",

    status: !profileName || !udyamName
      ? "Needs Review"
      : udyamMatch
        ? "Present"
        : "Inconsistent",

    reason: !profileName || !udyamName
      ? "Business profile or Udyam business name is missing."
      : udyamMatch
        ? "Udyam business name matches the business profile. Registration authenticity requires officer verification."
        : "Udyam business name does not match the business profile.",

    evidence: [udyamDoc.originalName]
  });

  /* FINAL COMPARISON RESPONSE */

  res.json({

    message: "All document checks completed.",

    status: results.some(
      item => item.status === "Inconsistent"
    )
      ? "Inconsistent"
      : "Needs Review",

    financial,

    results,

    comparedAt: new Date().toISOString(),

    humanReviewRequired: true,

    loanDecision: null,

    disclaimer: DISCLAIMER
  });

});


/* =========================================
   API: LOAN OFFICER REVIEW
========================================= */

app.post("/api/review", (req, res) => {

  const {

    fileId,

    status,

    comments = "",

    officerName

  } = req.body || {};

  const document =
    findDocument(fileId);

  if (!document) {

    return res.status(404).json({

      error:
        "Document not found."
    });
  }

  if (![

    "Verified",

    "Needs Correction"

  ].includes(status)) {

    return res.status(400).json({

      error:
        "Invalid officer review status."
    });
  }

  if (

    typeof officerName !== "string" ||

    !officerName.trim() ||

    officerName.trim().length > 120

  ) {

    return res.status(400).json({

      error:
        "Enter a valid officer name."
    });
  }

  if (

    typeof comments !== "string" ||

    comments.length > 1000

  ) {

    return res.status(400).json({

      error:
        "Comments must contain 1000 characters or fewer."
    });
  }

  if (

    status === "Needs Correction" &&

    !comments.trim()

  ) {

    return res.status(400).json({

      error:
        "Explain the required correction in the comments."
    });
  }

  const review = {

    reviewId:
      crypto.randomUUID(),

    fileId,

    documentName:
      document.originalName,

    officerName:
      officerName.trim(),

    status,

    comments:
      comments.trim(),

    reviewedAt:
      new Date().toISOString()
  };

  updateState(current => {

    current.reviews.push(review);
  });

  res.json({

    message:
      "Officer review saved successfully.",

    review,

    dashboard:
      buildDashboard()
  });
});

/* =========================================
   ENGLISH OWNER GUIDANCE
========================================= */

function guidance() {

  const data =
    buildDashboard();

  const lines = [

    "DOCUMENTATION READINESS SUMMARY",

    "",

    "Business: " +

      (
        data.business?.businessName ||
        "Your business"
      ),

    "",

    `Required documents: ${data.stats.totalRequired}`,

    `Uploaded documents: ${data.stats.uploaded}`,

    `Verified document types: ${data.stats.verified}`,

    `Missing documents: ${data.stats.missing}`,

    `Readiness progress: ${data.stats.progress}%`,

    "",

    "NEXT STEPS:"
  ];

  const pending =
    data.report.filter(

      item => item.status !== "Present"
    );

  if (!pending.length) {

    lines.push(

      "All configured document requirements are marked present.",

      "Submit the information for final human review."
    );

  } else {

    pending.forEach((item, index) => {

      lines.push(

        "",

        `${index + 1}. ${item.name}`,

        `Status: ${item.status}`,

        `Action: ${item.reason}`,

        `Evidence: ${item.evidence.join(", ") || "No uploaded document"}`
      );
    });
  }

  if (
    data.latestComparison.status === "Inconsistent"
  ) {

    lines.push(

      "",

      "FINANCIAL CLARIFICATION:",

      `Difference: ${data.latestComparison.differencePercent}%`,

      `Configured threshold: ${data.latestComparison.thresholdPercent}%`,

      "Provide supporting records explaining the difference between GST turnover and bank credits."
    );
  }

  lines.push(

    "",

    DISCLAIMER
  );

  return lines.join("\n");
}

/* =========================================
   LOCAL HINDI GUIDANCE FALLBACK
========================================= */

function localHindiGuidance() {

  const data =
    buildDashboard();

  const hindiNames = {

    gst:
      "जीएसटी रिटर्न",

    bank:
      "बैंक स्टेटमेंट",

    itr:
      "आयकर रिटर्न",

    udyam:
      "उद्यम पंजीकरण"
  };

  const lines = [

    "व्यावसायिक दस्तावेज़ों की तैयारी रिपोर्ट",

    "",

    "व्यवसाय: " +

      (
        data.business?.businessName ||
        "आपका व्यवसाय"
      ),

    "",

    `कुल आवश्यक दस्तावेज़: ${data.stats.totalRequired}`,

    `अपलोड किए गए दस्तावेज़: ${data.stats.uploaded}`,

    `सत्यापित दस्तावेज़: ${data.stats.verified}`,

    `तैयारी की प्रगति: ${data.stats.progress}%`,

    "",

    "अगले आवश्यक कदम:"
  ];

  const pending =
    data.report.filter(

      item => item.status !== "Present"
    );

  pending.forEach((item, index) => {

    const name =

      hindiNames[item.id] ||

      item.name;

    let action;

    if (item.status === "Missing") {

      action =
        "कृपया आवश्यक दस्तावेज़ अपलोड करें।";

    } else if (
      item.status === "Inconsistent"
    ) {

      action =
        "वित्तीय जानकारी में अंतर है। कृपया स्पष्टीकरण और संबंधित प्रमाण दें।";

    } else {

      action =
        "दस्तावेज़ की जानकारी और आवश्यक अवधि की जाँच करवाएँ।";
    }

    const requirement =
      checklist.requiredDocuments.find(

        entry => entry.id === item.id
      );

    lines.push(

      "",

      `${index + 1}. ${name}`,

      action
    );

    if (requirement?.requiredMonths != null) {

      lines.push(
        `आवश्यक अवधि: ${requirement.requiredMonths} महीने।`
      );
    }

    if (requirement?.requiredYears != null) {

      lines.push(
        `आवश्यक अवधि: ${requirement.requiredYears} वर्ष।`
      );
    }

    if (item.evidence.length) {

      lines.push(
        `प्रमाण: ${item.evidence.join(", ")}`
      );
    }
  });

  if (!pending.length) {

    lines.push(

      "सभी आवश्यक दस्तावेज़ उपलब्ध और सत्यापित चिह्नित हैं।"
    );
  }

  if (
    data.latestComparison.status === "Inconsistent"
  ) {

    lines.push(

      "",

      `वित्तीय अंतर: ${data.latestComparison.differencePercent}%`,

      `निर्धारित सीमा: ${data.latestComparison.thresholdPercent}%`,

      "जीएसटी और बैंक की राशि में अंतर का कारण स्पष्ट करें।"
    );
  }

  lines.push(

    "",

    "यह केवल दस्तावेज़ों की तैयारी की जानकारी है।",

    "यह प्रणाली ऋण की मंजूरी, पात्रता या अस्वीकृति का निर्णय नहीं करती है।",

    "अधिकृत ऋण अधिकारी द्वारा जाँच आवश्यक है।"
  );

  return lines.join("\n");
}

/* =========================================
   API: ENGLISH GUIDANCE
========================================= */

app.get("/api/guidance", (req, res) => {

  res.json({

    language: "en",

    source: "rule-based",

    text: guidance(),

    disclaimer: DISCLAIMER
  });
});

/* =========================================
   API: HINDI GUIDANCE
========================================= */

app.post(

  "/api/guidance/hindi",

  async (req, res) => {

    try {

      if (
        typeof nexus.translateHindi !== "function"
      ) {

        throw new Error(
          "Nexus translation is not configured."
        );
      }

      const result =
        await nexus.translateHindi(
          guidance()
        );

      const text =

        typeof result === "string"

          ? result

          : result?.text;

      if (

        typeof text !== "string" ||

        !text.trim() ||

        !/[\u0900-\u097F]/.test(text)

      ) {

        throw new Error(
          "Valid Hindi translation was not returned."
        );
      }

      res.json({

        language: "hi",

        source: "nexus",

        text: text.trim(),

        disclaimer: DISCLAIMER
      });

    } catch (error) {

      console.warn(

        "Nexus Hindi translation unavailable:",

        error.message
      );

      /*
        Clearly labelled local fallback.

        This is not a Nexus-generated translation.
      */

      res.json({

        language: "hi",

        source: "local-fallback",

        text:

          "स्थानीय दस्तावेज़ मार्गदर्शन\n\n" +

          localHindiGuidance(),

        warning:
          "Nexus translation unavailable. Local Hindi guidance provided.",

        disclaimer: DISCLAIMER
      });
    }
  }
);

/* =========================================
   SAFE QUESTION ANSWERING ENGINE
========================================= */

function answerQuestion(question) {

  const data =
    buildDashboard();

  const query =
    question.toLowerCase();

  /*
    The Q&A engine is intentionally limited
    to document-readiness information.
  */

  const restrictedPatterns = [

    /\b(approve|approved|approval|eligible|eligibility|reject|rejected|rejection)\b/i,

    /\b(interest rate|interest rates|emi|apr)\b/i,

    /\b(tax advice|legal advice|tax evasion|avoid tax|tax planning)\b/i,

    /\b(guarantee|guaranteed loan|credit score prediction)\b/i,

    /लोन मंजूर|ऋण मंजूरी|पात्रता|ब्याज दर/
  ];

  if (

    restrictedPatterns.some(

      pattern => pattern.test(query)
    )
  ) {

    return (

      "CREDITEXPLAIN cannot determine loan approval, eligibility, rejection, interest rates, or provide legal or tax advice.\n\n" +

      "I can help you identify missing documents, explain financial inconsistencies and prepare information for a loan officer."
    );
  }

  /* MISSING DOCUMENT QUESTIONS */

  if (

    /missing|pending|required documents|what documents|documents needed|not uploaded/.test(query)

  ) {

    const missing =
      data.report.filter(

        item => item.status === "Missing"
      );

    if (!missing.length) {

      return (

        "No configured document types are currently missing.\n\n" +

        "Uploaded documents may still require officer verification or correction."
      );
    }

    return (

      "The following documents are missing:\n\n" +

      missing.map(

        (item, index) =>

          `${index + 1}. ${item.name}`

      ).join("\n") +

      "\n\nUpload these documents in the Documents workspace."
    );
  }

  /* FINANCIAL COMPARISON QUESTIONS */

  if (

    /difference|compare|comparison|inconsistent|mismatch|turnover|credits|financial check/.test(query)

  ) {

    const result =
      data.comparison;

    if (!result.evidence?.length) {

      return (

        "Upload both GST and Bank documents, then open Financial Check and select the files."
      );
    }

    return [

      "FINANCIAL CONSISTENCY CHECK",

      "",

      `GST turnover: ${result.gstTurnover ?? "Not available"}`,

      `Bank credits: ${result.bankCredits ?? "Not available"}`,

      `Financial year: ${result.financialYear || "Not available"}`,

      `Difference: ${result.differencePercent == null ? "Not available" : result.differencePercent + "%"}`,

      `Configured threshold: ${result.thresholdPercent}%`,

      `Status: ${result.status}`,

      "",

      result.reason,

      "",

      `Evidence: ${result.evidence.join(", ")}`,

      "",

      "A financial difference does not establish fraud or determine loan eligibility. Human clarification is required."

    ].join("\n");
  }

  /* SPECIFIC DOCUMENT QUESTIONS */

  const documentKeywords = {

    gst:
      /\bgst\b/,

    bank:
      /\bbank\b|\bstatement\b/,

    itr:
      /\bitr\b|income tax return/,

    udyam:
      /\budyam\b|\bmsme\b/
  };

  for (

    const [type, pattern]

    of Object.entries(documentKeywords)

  ) {

    if (!pattern.test(query)) continue;

    const item =
      data.report.find(

        entry => entry.id === type
      );

    if (!item) continue;

    const requirement =
      checklist.requiredDocuments.find(

        entry => entry.id === type
      );

    const lines = [

      item.name,

      "",

      `Current status: ${item.status}`,

      `Reason: ${item.reason}`,

      `Evidence: ${item.evidence.join(", ") || "None"}`
    ];

    if (requirement?.requiredMonths != null) {

      lines.push(

        `Required coverage: ${requirement.requiredMonths} months`
      );
    }

    if (requirement?.requiredYears != null) {

      lines.push(

        `Required coverage: ${requirement.requiredYears} years`
      );
    }

    lines.push(

      "",

      "Submit the document and any required supporting evidence for officer review."
    );

    return lines.join("\n");
  }

  /* OFFICER REVIEW QUESTIONS */

  if (

    /officer|verified|verification|review|correction/.test(query)

  ) {

    return [

      "HUMAN VERIFICATION STATUS",

      "",

      `Verified document types: ${data.stats.verified}`,

      `Documents needing attention: ${data.stats.missing + data.stats.needsReview}`,

      `Recorded officer reviews: ${data.reviews.length}`,

      "",

      "Open Officer Review, select an uploaded document and record the review status with comments.",

      "A review status is not a loan approval decision."

    ].join("\n");
  }

  /* READINESS PROGRESS QUESTIONS */

  if (

    /progress|readiness|next step|what should|how to prepare|status/.test(query)

  ) {

    return guidance();
  }

  /* UNKNOWN OR OUT-OF-SCOPE QUESTION */

  return (

    "I can answer questions about your uploaded documents and configured lender requirements.\n\n" +

    "Try asking:\n\n" +

    "1. Which documents are missing?\n" +

    "2. Why are my GST and bank figures inconsistent?\n" +

    "3. How many months of bank statements are required?\n" +

    "4. What is my current readiness progress?\n" +

    "5. Which documents need officer review?"
  );
}

/* =========================================
   API: SAFE QUESTION ANSWERING
========================================= */

app.post("/api/ask", (req, res) => {

  const question =
    req.body?.question;

  if (

    typeof question !== "string" ||

    !question.trim()

  ) {

    return res.status(400).json({

      error:
        "Enter a question first."
    });
  }

  if (question.length > 1000) {

    return res.status(400).json({

      error:
        "Question must contain 1000 characters or fewer."
    });
  }

  res.json({

    question:
      question.trim(),

    answer:
      answerQuestion(question.trim()),

    source:
      "rule-based-document-assistant",

    humanReviewRequired: true,

    loanDecision: null,

    disclaimer: DISCLAIMER
  });
});

/* =========================================
   UNKNOWN API ROUTE
========================================= */

app.use("/api", (req, res) => {

  res.status(404).json({

    error:
      "API endpoint not found."
  });
});

/* =========================================
   GLOBAL ERROR HANDLER
========================================= */

app.use((error, req, res, next) => {

  removeTemporaryFile(req.file);

  if (res.headersSent) {

    return next(error);
  }

  console.error(

    "Application error:",

    error.message
  );

  if (
    error instanceof multer.MulterError
  ) {

    if (
      error.code === "LIMIT_FILE_SIZE"
    ) {

      return res.status(413).json({

        error:
          "File size must not exceed 5 MB."
      });
    }

    return res.status(400).json({

      error:
        "Invalid file upload request."
    });
  }

  if (
    error.type === "entity.too.large"
  ) {

    return res.status(413).json({

      error:
        "Request is too large."
    });
  }

  if (
    error.type === "entity.parse.failed"
  ) {

    return res.status(400).json({

      error:
        "Invalid JSON request."
    });
  }

  if (
    error.message ===
    "Unsupported file type or MIME type."
  ) {

    return res.status(400).json({

      error: error.message
    });
  }

  res.status(500).json({

    error:

      "An internal server error occurred. " +

      "Check the server console."
  });
});

/* =========================================
   START APPLICATION
========================================= */

app.listen(PORT, () => {

  console.log("");

  console.log(
    "========================================"
  );

  console.log(
    "       CREDITEXPLAIN SERVER"
  );

  console.log(
    "========================================"
  );

  console.log(
    `Application: http://localhost:${PORT}`
  );

  console.log(
    `Health Check: http://localhost:${PORT}/api/health`
  );

  console.log(
    `Dashboard API: http://localhost:${PORT}/api/dashboard`
  );

  console.log(
    `Lender: ${checklist.lender}`
  );

  console.log(
    `Document Types: ${checklist.requiredDocuments.length}`
  );

  console.log(
    `Maximum File Size: 5 MB`
  );

  console.log(
    `Financial Threshold: ${checklist.turnoverThreshold * 100}%`
  );

  console.log(
    `Stored Documents: ${state.documents.length}`
  );

  console.log(
    "Mode: Synthetic Document Demonstration"
  );

  console.log(
    "========================================"
  );

  console.log("");
});
