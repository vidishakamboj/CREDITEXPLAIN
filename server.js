
require("dotenv").config();

const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const { extractPDF, extractFinancialData } =
  require("./services/pdfService");

const nexus = require("./services/nexusService");

const app = express();
const PORT = process.env.PORT || 3000;

const dataDir = path.join(__dirname, "data");
const uploadDir = path.join(__dirname, "uploads");
const statePath = path.join(dataDir, "app-state.json");

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadDir, { recursive: true });

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

function loadChecklist() {
  return JSON.parse(
    fs.readFileSync(
      path.join(dataDir, "lender-checklist.json"),
      "utf8"
    )
  );
}

const checklist = loadChecklist();

function loadState() {
  if (!fs.existsSync(statePath)) {
    return {
      documents: [],
      reviews: [],
      business: null,
      descriptions: []
    };
  }

  const saved = JSON.parse(
    fs.readFileSync(statePath, "utf8")
  );

  return {
    documents: saved.documents || [],
    reviews: saved.reviews || [],
    business: saved.business || null,
    descriptions: saved.descriptions || []
  };
}

const state = loadState();

function saveState() {
  const temporary = statePath + ".tmp";

  fs.writeFileSync(
    temporary,
    JSON.stringify(state, null, 2)
  );

  fs.renameSync(temporary, statePath);
}

const documentTypes = {
  gst: "GST Return Summary",
  bank: "Bank Statements",
  itr: "Income Tax Returns",
  udyam: "Udyam Registration"
};

const allowed = {
  ".pdf": ["application/pdf"],
  ".png": ["image/png"],
  ".jpg": ["image/jpeg"],
  ".jpeg": ["image/jpeg"],
  ".mp3": ["audio/mpeg", "audio/mp3"],
  ".wav": ["audio/wav", "audio/x-wav", "audio/wave"],
  ".m4a": ["audio/mp4", "audio/x-m4a"]
};

const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) => {
    cb(
      null,
      crypto.randomUUID() +
      path.extname(file.originalname).toLowerCase()
    );
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 8 * 1024 * 1024
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(
      file.originalname
    ).toLowerCase();

    cb(null, !!allowed[ext]?.includes(file.mimetype));
  }
});

function magicValid(buffer, ext) {
  if (ext === ".pdf") {
    return buffer.subarray(0, 1024)
      .toString("latin1")
      .includes("%PDF-");
  }

  if (ext === ".png") {
    return buffer.subarray(0, 8).equals(
      Buffer.from("89504e470d0a1a0a", "hex")
    );
  }

  if (ext === ".jpg" || ext === ".jpeg") {
    return buffer.subarray(0, 3).equals(
      Buffer.from("ffd8ff", "hex")
    );
  }

  if (ext === ".mp3") {
    return (
      buffer.subarray(0, 3).toString() === "ID3" ||
      (buffer[0] === 255 &&
        (buffer[1] & 224) === 224)
    );
  }

  if (ext === ".wav") {
    return (
      buffer.subarray(0, 4).toString() === "RIFF" &&
      buffer.subarray(8, 12).toString() === "WAVE"
    );
  }

  if (ext === ".m4a") {
    return buffer.subarray(4, 8).toString() === "ftyp";
  }

  return false;
}

function latestDocument(type) {
  return [...state.documents]
    .reverse()
    .find(doc => doc.type === type);
}

function latestReview(fileId) {
  return [...state.reviews]
    .reverse()
    .find(review => review.fileId === fileId);
}

function safeDocument(doc) {
  return {
    fileId: doc.fileId,
    originalName: doc.originalName,
    type: doc.type,
    typeName: documentTypes[doc.type],
    pages: doc.pages,
    modality: doc.modality || "pdf",
    extracted: doc.extracted,
    uploadedAt: doc.uploadedAt,
    review: latestReview(doc.fileId) || null
  };
}

function validNumber(value) {
  return (
    typeof value === "number" &&
    Number.isFinite(value)
  );
}

function normalizeYear(value) {
  return String(value || "")
    .replace(/\s/g, "")
    .replace(/[–—]/g, "-");
}

function compareFinancials(gstDoc, bankDoc) {
  if (!gstDoc || !bankDoc) {
    return {
      status: "Needs Review",
      reason: "Both GST and Bank documents are required",
      evidence: [],
      humanReviewRequired: true,
      loanDecision: null
    };
  }

  const gstTurnover =
    gstDoc.extracted?.annualTurnover;

  const bankCredits =
    bankDoc.extracted?.annualBankCredits;

  const gstYear = normalizeYear(
    gstDoc.extracted?.financialYear
  );

  const bankYear = normalizeYear(
    bankDoc.extracted?.financialYear
  );

  const evidence = [
    gstDoc.originalName,
    bankDoc.originalName
  ];

  const base = {
    gstTurnover: validNumber(gstTurnover)
      ? gstTurnover : null,
    bankCredits: validNumber(bankCredits)
      ? bankCredits : null,
    financialYear:
      gstYear && gstYear === bankYear
        ? gstYear : null,
    evidence,
    humanReviewRequired: true,
    loanDecision: null
  };

  if (
    !validNumber(gstTurnover) ||
    !validNumber(bankCredits) ||
    gstTurnover <= 0 ||
    bankCredits < 0
  ) {
    return {
      ...base,
      status: "Needs Review",
      reason: "Financial amounts could not be extracted"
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
      reason: "Financial years are missing or do not match"
    };
  }

  const differencePercent =
    Math.abs(gstTurnover - bankCredits) /
    gstTurnover * 100;

  const thresholdPercent =
    (checklist.turnoverThreshold ?? 0.2) * 100;

  const inconsistent =
    differencePercent > thresholdPercent;

  return {
    ...base,
    differencePercent:
      Number(differencePercent.toFixed(2)),
    thresholdPercent,
    status: inconsistent
      ? "Inconsistent"
      : "Needs Review",
    reason: inconsistent
      ? `Difference exceeds ${thresholdPercent}%; clarification required`
      : "Within threshold; officer verification required"
  };
}

function documentAssessment(type, business, comparison) {
  const doc = latestDocument(type);

  const required = checklist.requiredDocuments.find(
    item => item.id === type
  );

  const result = {
    id: type,
    name: documentTypes[type],
    status: "Missing",
    reason: "Document not uploaded",
    evidence: [],
    fileId: doc?.fileId || null
  };

  if (!doc) return result;

  result.evidence = [doc.originalName];

  const review = latestReview(doc.fileId);

  if (review?.status === "Needs Correction") {
    result.status = "Needs Review";
    result.reason =
      "Officer requested correction: " +
      (review.comments || "Review document");

    return result;
  }

  let complete = true;
  let reason = "Uploaded; awaiting officer verification";

  if (type === "bank") {
    const months = Number(
      doc.extracted?.monthsCovered ??
      business?.bankMonths ??
      0
    );

    const needed = required?.requiredMonths || 12;

    if (months < needed) {
      complete = false;
      reason = `${months} of ${needed} months available`;
    }

    if (!validNumber(doc.extracted?.annualBankCredits)) {
      complete = false;
      reason = "Bank credits could not be extracted";
    }
  }

  if (type === "itr") {
    const years = Number(
      doc.extracted?.yearsCovered ??
      business?.itrYears ??
      0
    );

    const needed = required?.requiredYears || 2;

    if (years < needed) {
      complete = false;
      reason = `${years} of ${needed} years available`;
    }
  }

  if (type === "gst") {
    if (!validNumber(doc.extracted?.annualTurnover)) {
      complete = false;
      reason = "GST turnover could not be extracted";
    }
  }

  if (
    (type === "gst" || type === "bank") &&
    comparison?.status === "Inconsistent"
  ) {
    result.status = "Inconsistent";
    result.reason =
      "GST and bank figures require clarification";
    return result;
  }

  if (!complete) {
    result.status = "Needs Review";
    result.reason = reason;
  } else if (review?.status === "Verified") {
    result.status = "Present";
    result.reason =
      "Document marked verified by loan officer";
  } else {
    result.status = "Needs Review";
    result.reason = reason;
  }

  return result;
}

function buildDashboard() {
  const comparison = compareFinancials(
    latestDocument("gst"),
    latestDocument("bank")
  );

  const report = Object.keys(documentTypes).map(
    type => documentAssessment(
      type,
      state.business,
      comparison
    )
  );

  const verified = report.filter(
    item => item.status === "Present"
  ).length;

  const uploaded = report.filter(
    item => item.fileId !== null
  ).length;

  return {
    business: state.business,
    lender: checklist.lender,
    checklist: checklist.requiredDocuments,
    report,
    comparison,
    documents: state.documents
      .map(safeDocument)
      .reverse(),
    reviews: [...state.reviews].reverse(),
    descriptions: [...state.descriptions].reverse(),
    stats: {
      totalRequired: report.length,
      uploaded,
      verified,
      missing: report.filter(
        item => item.status === "Missing"
      ).length,
      needsReview: report.filter(
        item => [
          "Needs Review",
          "Inconsistent"
        ].includes(item.status)
      ).length,
      progress: Math.round(
        verified / Math.max(report.length, 1) * 100
      )
    },
    disclaimer:
      "Document readiness only. No loan approval or eligibility decision."
  };
}

// EXISTING DASHBOARD
app.get("/api/dashboard", (req, res) => {
  res.json(buildDashboard());
});

// NEW CHECKLIST ENDPOINT
app.get("/api/checklist", (req, res) => {
  res.json({
    lender: checklist.lender,
    requiredDocuments: checklist.requiredDocuments,
    turnoverThreshold: checklist.turnoverThreshold
  });
});

// EXISTING BUSINESS PROFILE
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
    !businessName.trim()
  ) {
    return res.status(400).json({
      error: "Business name is required"
    });
  }

  const amount = Number(loanAmount);
  const months = Number(bankMonths);
  const years = Number(itrYears);

  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !Number.isInteger(months) ||
    months < 0 ||
    !Number.isInteger(years) ||
    years < 0
  ) {
    return res.status(400).json({
      error: "Enter valid loan amount, months and years"
    });
  }

  state.business = {
    businessName: businessName.trim().slice(0, 120),
    businessType: String(businessType || "").slice(0, 80),
    loanAmount: amount,
    bankMonths: months,
    itrYears: years,
    gstAvailable: gstAvailable === true,
    udyamAvailable: udyamAvailable === true
  };

  saveState();
  res.json(buildDashboard());
});

// UPDATED PDF + IMAGE UPLOAD
app.post(
  "/api/upload",
  upload.single("document"),
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({
        error: "Select a valid PDF or image (JPG/PNG)"
      });
    }

    try {
      const type = req.body.documentType;

      if (!documentTypes[type]) {
        return res.status(400).json({
          error: "Select a valid document type"
        });
      }

      const ext = path.extname(req.file.filename);
      const buffer = fs.readFileSync(req.file.path);

      if (!magicValid(buffer, ext)) {
        return res.status(400).json({
          error: "Invalid file signature"
        });
      }

      if (![
        ".pdf",
        ".jpg",
        ".jpeg",
        ".png"
      ].includes(ext)) {
        return res.status(400).json({
          error: "Use PDF, JPG or PNG"
        });
      }

      let extracted;
      let pages = null;

      const modality =
        ext === ".pdf" ? "pdf" : "image";

      if (modality === "pdf") {
        const pdf = await extractPDF(req.file.path);

        if (!pdf.text.trim()) {
          return res.status(422).json({
            error:
              "Scanned PDF has no selectable text. Upload a JPG/PNG image for Nexus image extraction."
          });
        }

        pages = pdf.pages;
        extracted = extractFinancialData(pdf.text);
      } else {
        const ai = await nexus.extractImage(
          req.file.path,
          req.file.mimetype,
          type
        );

        extracted = {
          annualTurnover: validNumber(ai.annualTurnover)
            ? ai.annualTurnover : null,
          annualBankCredits: validNumber(ai.annualBankCredits)
            ? ai.annualBankCredits : null,
          financialYear:
            typeof ai.financialYear === "string"
              ? ai.financialYear : null,
          monthsCovered:
            Number.isInteger(ai.monthsCovered)
              ? ai.monthsCovered : null,
          yearsCovered:
            Number.isInteger(ai.yearsCovered)
              ? ai.yearsCovered : null,
          notes: String(ai.notes || "").slice(0, 500)
        };
      }

      const document = {
        fileId: req.file.filename,
        originalName: path.basename(
          req.file.originalname
        ).slice(0, 180),
        type,
        pages,
        modality,
        extracted,
        uploadedAt: new Date().toISOString()
      };

      state.documents.push(document);
      saveState();

      res.json({
        message: "Document uploaded and analyzed",
        document: safeDocument(document),
        dashboard: buildDashboard()
      });
    } catch (error) {
      console.error("Upload error:", error);

      res.status(502).json({
        error: error.message || "Extraction failed"
      });
    } finally {
      if (
        req.file &&
        fs.existsSync(req.file.path)
      ) {
        fs.unlinkSync(req.file.path);
      }
    }
  }
);

// NEW AUDIO TRANSCRIPTION
app.post(
  "/api/audio",
  upload.single("audio"),
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({
        error: "Select an MP3, WAV or M4A audio file"
      });
    }

    try {
      const ext = path.extname(req.file.filename);

      if (
        ![".mp3", ".wav", ".m4a"].includes(ext) ||
        !magicValid(
          fs.readFileSync(req.file.path),
          ext
        )
      ) {
        return res.status(400).json({
          error: "Invalid audio file"
        });
      }

      if (ext === ".m4a") {
        return res.status(422).json({
          error:
            "M4A transcription is not configured. Convert to MP3/WAV."
        });
      }

      const result = await nexus.transcribeAudio(
        req.file.path,
        req.file.mimetype
      );

      if (
        typeof result.transcript !== "string" ||
        !result.transcript.trim()
      ) {
        throw new Error("No transcript returned");
      }

      const description = {
        id: crypto.randomUUID(),
        transcript: result.transcript.slice(0, 5000),
        originalName: path.basename(
          req.file.originalname
        ).slice(0, 180),
        uploadedAt: new Date().toISOString()
      };

      state.descriptions.push(description);
      saveState();

      res.json({
        description,
        dashboard: buildDashboard()
      });
    } catch (error) {
      console.error("Audio error:", error);

      res.status(502).json({
        error:
          error.message || "Audio processing failed"
      });
    } finally {
      if (
        req.file &&
        fs.existsSync(req.file.path)
      ) {
        fs.unlinkSync(req.file.path);
      }
    }
  }
);

// EXISTING FINANCIAL COMPARISON
app.post("/api/compare-financials", (req, res) => {
  const { gstFileId, bankFileId } = req.body || {};

  const gstDoc = state.documents.find(
    doc =>
      doc.fileId === gstFileId &&
      doc.type === "gst"
  );

  const bankDoc = state.documents.find(
    doc =>
      doc.fileId === bankFileId &&
      doc.type === "bank"
  );

  if (!gstDoc || !bankDoc) {
    return res.status(400).json({
      error: "Select uploaded GST and Bank documents"
    });
  }

  res.json(compareFinancials(gstDoc, bankDoc));
});

// EXISTING OFFICER REVIEW
app.post("/api/review", (req, res) => {
  const {
    fileId,
    status,
    comments,
    officerName
  } = req.body || {};

  const document = state.documents.find(
    doc => doc.fileId === fileId
  );

  if (!document) {
    return res.status(404).json({
      error: "Document not found"
    });
  }

  if (![
    "Verified",
    "Needs Correction"
  ].includes(status)) {
    return res.status(400).json({
      error: "Invalid review status"
    });
  }

  if (
    typeof officerName !== "string" ||
    !officerName.trim()
  ) {
    return res.status(400).json({
      error: "Officer name is required"
    });
  }

  if (
    typeof comments !== "string" ||
    comments.length > 1000
  ) {
    return res.status(400).json({
      error: "Comments must be 1000 characters or fewer"
    });
  }

  const review = {
    reviewId: crypto.randomUUID(),
    fileId,
    documentName: document.originalName,
    officerName: officerName.trim().slice(0, 120),
    status,
    comments: comments.trim(),
    reviewedAt: new Date().toISOString()
  };

  state.reviews.push(review);
  saveState();

  res.json({
    message: "Officer review saved",
    review,
    dashboard: buildDashboard()
  });
});

// NEW OWNER GUIDANCE
function guidance() {
  const data = buildDashboard();

  const lines = data.report
    .filter(item => item.status !== "Present")
    .map(item =>
      `${item.name}: ${item.status}. ${item.reason}. ` +
      `Evidence: ${item.evidence.join(", ") || "none"}`
    );

  return (
    `Documentation readiness summary for ` +
    `${data.business?.businessName || "the business"}. ` +
    (
      lines.length
        ? lines.join(" ")
        : "All listed documents are marked present, subject to officer review."
    ) +
    " Please clarify financial differences and submit missing documents." +
    " A loan officer must review the information." +
    " This tool cannot predict or determine loan approval, eligibility or rejection."
  );
}

app.get("/api/guidance", (req, res) => {
  res.json({
    language: "en",
    text: guidance(),
    disclaimer: buildDashboard().disclaimer
  });
});

// NEW HINDI GUIDANCE THROUGH NEXUS
app.post("/api/guidance/hindi", async (req, res) => {
  try {
    const text = await nexus.translateHindi(
      guidance()
    );

    res.json({
      language: "hi",
      text,
      disclaimer: buildDashboard().disclaimer
    });
  } catch (error) {
    res.status(502).json({
      error: error.message
    });
  }
});

// NEW SAFE Q&A
app.post("/api/ask", (req, res) => {
  const question = String(
    req.body?.question || ""
  ).slice(0, 1000);

  if (!question.trim()) {
    return res.status(400).json({
      error: "Ask a question first"
    });
  }

  res.json({
    question,
    answer: guidance(),
    disclaimer: buildDashboard().disclaimer
  });
});

// ERROR HANDLER
app.use((err, req, res, next) => {
  res.status(
    err instanceof multer.MulterError ? 413 : 400
  ).json({
    error: err.message || "Request failed"
  });
});

app.listen(PORT, () => {
  console.log(
    `CREDITEXPLAIN running at http://localhost:${PORT}`
  );
});
