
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

const app = express();
const PORT = process.env.PORT || 3000;

const uploadDir = path.join(__dirname, "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

const checklist = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "data", "lender-checklist.json"),
    "utf8"
  )
);

const extractedDocuments = new Map();

const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) => {
    cb(null, crypto.randomUUID());
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === "application/pdf") {
      cb(null, true);
    } else {
      cb(new Error("Only PDF documents are supported"));
    }
  }
});

// Upload and extract PDF
app.post("/api/upload", upload.single("document"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({
      error: "Please upload a PDF"
    });
  }

  try {
    const buffer = fs.readFileSync(req.file.path);

    const header = buffer.subarray(0, 1024).toString("latin1");

if (!header.includes("%PDF-")) {
  fs.unlinkSync(req.file.path);

  return res.status(400).json({
    error: "Invalid PDF. Please export the document using Save as PDF."
  });
}

    const pdf = await extractPDF(req.file.path);

    if (!pdf.text.trim()) {
      fs.unlinkSync(req.file.path);
      return res.status(422).json({
        error: "No selectable text found in PDF"
      });
    }

    const extracted = extractFinancialData(pdf.text);

    const document = {
      fileId: req.file.filename,
      originalName: req.file.originalname,
      pages: pdf.pages,
      extracted,
      verified: false
    };

    extractedDocuments.set(req.file.filename, document);

    return res.json({
      message: "PDF uploaded and analyzed",
      ...document
    });

  } catch (error) {
    if (fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }

    console.error(error.message);

    return res.status(500).json({
      error: "PDF extraction failed"
    });
  }
});

// Generate readiness report
app.post("/api/analyze", (req, res) => {
  const {
    businessName,
    businessType,
    loanAmount,
    bankMonths,
    itrYears,
    gstAvailable,
    udyamAvailable
  } = req.body;

  const amount = Number(loanAmount);
  const months = Number(bankMonths);
  const years = Number(itrYears);

  if (
    typeof businessName !== "string" ||
    !businessName.trim() ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !Number.isInteger(months) ||
    months < 0 ||
    !Number.isInteger(years) ||
    years < 0
  ) {
    return res.status(400).json({
      error: "Invalid business information"
    });
  }

  const report = checklist.requiredDocuments.map(doc => {
    let status = "Needs Review";
    let reason = "Evidence not independently verified";

    if (doc.id === "gst" && !gstAvailable) {
      status = "Missing";
      reason = "GST summary not provided";
    }

    if (doc.id === "bank" && months < doc.requiredMonths) {
      status = "Missing";
      reason = `${months} of ${doc.requiredMonths} months declared`;
    }

    if (doc.id === "itr" && years < doc.requiredYears) {
      status = "Missing";
      reason = `${years} of ${doc.requiredYears} years declared`;
    }

    if (doc.id === "udyam" && !udyamAvailable) {
      status = "Missing";
      reason = "Udyam registration not provided";
    }

    return {
      id: doc.id,
      document: doc.name,
      status,
      reason,
      evidence: null
    };
  });

  res.json({
    businessName: businessName.trim(),
    businessType,
    loanAmount: amount,
    report,
    humanReviewRequired: true,
    loanDecision: null,
    disclaimer:
      "Document readiness only. No loan approval or eligibility decision."
  });
});

// Compare GST and bank documents
app.post("/api/compare-financials", (req, res) => {
  const { gstFileId, bankFileId } = req.body;

  const gstDoc = extractedDocuments.get(gstFileId);
  const bankDoc = extractedDocuments.get(bankFileId);

  if (!gstDoc || !bankDoc) {
    return res.status(400).json({
      error: "Upload both GST and Bank PDFs first"
    });
  }

  if (gstFileId === bankFileId) {
    return res.status(400).json({
      error: "Select two different documents"
    });
  }

  const gstTurnover = gstDoc.extracted.annualTurnover;
  const bankCredits = bankDoc.extracted.annualBankCredits;

  const evidence = [
    gstDoc.originalName,
    bankDoc.originalName
  ];

  if (
    !Number.isFinite(gstTurnover) ||
    !Number.isFinite(bankCredits) ||
    gstTurnover <= 0 ||
    bankCredits < 0
  ) {
    return res.json({
      status: "Needs Review",
      reason: "Required financial values could not be extracted",
      evidence,
      humanReviewRequired: true,
      loanDecision: null
    });
  }

  const gstYear = gstDoc.extracted.financialYear;
  const bankYear = bankDoc.extracted.financialYear;

  if (!gstYear || !bankYear || gstYear !== bankYear) {
    return res.json({
      status: "Needs Review",
      reason: "Financial years are missing or do not match",
      evidence,
      humanReviewRequired: true,
      loanDecision: null
    });
  }

  const differencePercent =
    Math.abs(gstTurnover - bankCredits) / gstTurnover * 100;

  const threshold = checklist.turnoverThreshold * 100;

  const inconsistent = differencePercent > threshold;

  res.json({
    gstTurnover,
    bankCredits,
    financialYear: gstYear,
    differencePercent: Number(differencePercent.toFixed(2)),
    thresholdPercent: threshold,
    status: inconsistent ? "Inconsistent" : "Needs Review",
    reason: inconsistent
      ? `Difference exceeds ${threshold}%`
      : "Within threshold; human verification required",
    evidence,
    humanReviewRequired: true,
    loanDecision: null
  });
});

// Loan officer review demo
app.post("/api/review", (req, res) => {
  const { status, comments } = req.body;

  if (!["Verified", "Needs Correction"].includes(status)) {
    return res.status(400).json({
      error: "Invalid review status"
    });
  }

  res.json({
    reviewStatus: status,
    comments: String(comments || "").slice(0, 1000),
    loanDecision: null,
    message: "Demo review recorded for this session"
  });
});

// Error handler
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({
      error: err.message
    });
  }

  if (err) {
    return res.status(400).json({
      error: err.message
    });
  }

  res.status(500).json({ error: "Server error" });
});

app.listen(PORT, () => {
  console.log(
    `CREDITEXPLAIN running at http://localhost:${PORT}`
  );
});
