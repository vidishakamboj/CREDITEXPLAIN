
const fs = require("fs/promises");
const pdfParse = require("pdf-parse");

/* =========================================
   CREDITEXPLAIN
   ADVANCED PDF EXTRACTION SERVICE
========================================= */

const MAX_FILE_SIZE = 5 * 1024 * 1024;

/* =========================================
   NORMALIZE TEXT
========================================= */

function normalizeText(text) {
  return String(text || "")
    .normalize("NFKC")
    .replace(/\u00A0/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[–—−]/g, "-")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/* =========================================
   PDF EXTRACTION
========================================= */

async function extractPDF(filePath) {
  try {
    const stats = await fs.stat(filePath);

    if (!stats.isFile()) {
      throw new Error("Invalid PDF file.");
    }

    if (stats.size === 0) {
      throw new Error("PDF file is empty.");
    }

    if (stats.size > MAX_FILE_SIZE) {
      throw new Error("PDF exceeds the 5 MB limit.");
    }

    const buffer = await fs.readFile(filePath);

    const header = buffer
      .subarray(0, 1024)
      .toString("latin1");

    if (!header.includes("%PDF-")) {
      throw new Error("Invalid PDF file signature.");
    }

    const result = await pdfParse(buffer);

    const text = normalizeText(result.text);
    const pages = Number(result.numpages) || 0;

    console.log("PDF extraction completed:", {
      pages,
      characters: text.length,
      selectableText: text.length > 0
    });

    return {
      text,
      pages
    };

  } catch (error) {
    console.error(
      "PDF extraction error:",
      error.message
    );

    const message = String(error.message || "");

    if (
      /xref|end of file|invalid number|invalid pdf structure/i
        .test(message)
    ) {
      throw new Error(
        "PDF structure could not be parsed. " +
        "Regenerate the synthetic PDF or export it again."
      );
    }

    throw new Error(
      "Unable to extract PDF: " + message
    );
  }
}

/* =========================================
   REGEX HELPER
========================================= */

function escapeRegex(value) {
  return String(value).replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );
}

/* =========================================
   FINANCIAL AMOUNT PARSER
========================================= */

function parseAmount(value, unit = "") {
  if (value === null || value === undefined) {
    return null;
  }

  const cleaned = String(value)
    .replace(/,/g, "")
    .trim();

  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }

  const multipliers = {
    thousand: 1000,
    thousands: 1000,
    lakh: 100000,
    lakhs: 100000,
    lac: 100000,
    lacs: 100000,
    crore: 10000000,
    crores: 10000000,
    million: 1000000,
    millions: 1000000
  };

  const amount =
    Number(cleaned) *
    (multipliers[unit.toLowerCase().trim()] || 1);

  if (
    !Number.isFinite(amount) ||
    amount < 0 ||
    amount > Number.MAX_SAFE_INTEGER
  ) {
    return null;
  }

  return Number(amount.toFixed(2));
}

/* =========================================
   EXTRACT AMOUNTS
========================================= */

function extractAmount(text, labels) {
  const labelList = Array.isArray(labels)
    ? labels
    : [labels];

  const amounts = [];

  for (const label of labelList) {
    const pattern = new RegExp(
      "(?:^|\\n|\\b)" +
      escapeRegex(label) +
      "[ \\t]*[:=\\-]?[ \\t]*" +
      "(?:INR|Rs\\.?|₹)?[ \\t]*" +
      "([0-9]+(?:,[0-9]+)*(?:\\.[0-9]{1,2})?)" +
      "(?:[ \\t]*(thousands?|lakhs?|lacs?|crores?|millions?))?" +
      "(?![\\d.,])",
      "gi"
    );

    for (const match of text.matchAll(pattern)) {
      const amount = parseAmount(
        match[1],
        match[2] || ""
      );

      if (amount !== null) {
        amounts.push(amount);
      }
    }
  }

  const unique = [...new Set(amounts)];

  return unique.length === 1
    ? unique[0]
    : null;
}

/* =========================================
   FINANCIAL YEAR
========================================= */

function normalizeFinancialYear(startValue, endValue) {
  const start = Number(startValue);
  let end = Number(endValue);

  if (String(endValue).length === 2) {
    end = Math.floor(start / 100) * 100 + end;

    if (end < start) {
      end += 100;
    }
  }

  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 1900 ||
    start > 2200 ||
    end !== start + 1
  ) {
    return null;
  }

  return `${start}-${end}`;
}

function extractFinancialYear(text) {
  const pattern =
    /\b(?:Financial\s*Year|Fiscal\s*Year|F\.?\s*Y\.?)\s*[:=\-]?\s*(\d{4})\s*[-/]\s*(\d{4}|\d{2})\b/gi;

  const years = [];

  for (const match of text.matchAll(pattern)) {
    const year = normalizeFinancialYear(
      match[1],
      match[2]
    );

    if (year) {
      years.push(year);
    }
  }

  const unique = [...new Set(years)];

  return unique.length === 1
    ? unique[0]
    : null;
}

/* =========================================
   GENERIC TEXT FIELD EXTRACTION
========================================= */

function extractTextField(text, labels, maxLength = 120) {
  const values = [];

  for (const label of labels) {
    const pattern = new RegExp(
      "(?:^|\\n|\\b)" +
      escapeRegex(label) +
      "[ \\t]*[:=][ \\t]*([^\\n]+)",
      "gi"
    );

    for (const match of text.matchAll(pattern)) {
      const value = match[1]
        .split(
          /\s+(?:Financial Year|Annual Turnover|GSTIN|PAN|Account Number|Business Type|Enterprise Type|Registration Date)\s*[:=]/i
        )[0]
        .trim()
        .slice(0, maxLength);

      if (value) {
        values.push(value);
      }
    }
  }

  const unique = new Map();

  for (const value of values) {
    unique.set(
      value.toLowerCase(),
      value
    );
  }

  return unique.size === 1
    ? [...unique.values()][0]
    : null;
}

/* =========================================
   BUSINESS NAME
========================================= */

function extractBusinessName(text) {
  return extractTextField(text, [
    "Business Name",
    "Company Name",
    "Enterprise Name",
    "Name of Business",
    "Name of the Business",
    "Name of Enterprise",
    "Trade Name"
  ]);
}

/* =========================================
   COVERAGE EXTRACTION
========================================= */

function extractCoverage(text, patterns, maximum) {
  const values = [];

  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const value = Number(match[1]);

      if (
        Number.isInteger(value) &&
        value >= 0 &&
        value <= maximum
      ) {
        values.push(value);
      }
    }
  }

  const unique = [...new Set(values)];

  return unique.length === 1
    ? unique[0]
    : null;
}

/* =========================================
   BANK STATEMENT MONTHS
========================================= */

function extractMonthsCovered(text) {
  return extractCoverage(text, [
    /Months\s*Covered\s*[:=\-]?\s*(\d{1,3})\b/gi,
    /Statement\s*Months\s*[:=\-]?\s*(\d{1,3})\b/gi,
    /Bank\s*Statement\s*Months\s*[:=\-]?\s*(\d{1,3})\b/gi,
    /Number\s*of\s*Months\s*[:=\-]?\s*(\d{1,3})\b/gi,
    /Statement\s*(?:Period|Duration|Coverage)\s*[:=\-]?\s*(\d{1,3})\s*months?\b/gi,
    /Statement\s*Covers\s*(\d{1,3})\s*months?\b/gi
  ], 120);
}

/* =========================================
   ITR YEARS
========================================= */

function extractYearsCovered(text) {
  return extractCoverage(text, [
    /Years\s*Covered\s*[:=\-]?\s*(\d{1,2})\b/gi,
    /ITR\s*Years\s*[:=\-]?\s*(\d{1,2})\b/gi,
    /Number\s*of\s*ITR\s*Years\s*[:=\-]?\s*(\d{1,2})\b/gi,
    /Income\s*Tax\s*Return\s*Years\s*[:=\-]?\s*(\d{1,2})\b/gi,
    /ITR\s*(?:Period|Duration|Coverage)\s*[:=\-]?\s*(\d{1,2})\s*years?\b/gi,
    /ITR\s*Covers\s*(\d{1,2})\s*years?\b/gi
  ], 20);
}

/* =========================================
   UDYAM REGISTRATION DETAILS
========================================= */

function extractRegistrationNumber(text) {
  const reference = extractTextField(text, [
    "Udyam Registration Number",
    "Udyam Registration No.",
    "Udyam Number",
    "Registration Reference",
    "Registration Number",
    "Registration No."
  ], 80);

  if (reference) {
    const normalized = reference
      .toUpperCase()
      .trim();

    if (
      /^[A-Z0-9][A-Z0-9-]{3,79}$/.test(normalized)
    ) {
      return normalized;
    }
  }

  return null;
}

function extractRegistrationDate(text) {
  const value = extractTextField(text, [
    "Registration Date",
    "Date of Registration",
    "Date of Udyam Registration"
  ], 30);

  if (!value) {
    return null;
  }

  const match = value.match(
    /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/
  );

  if (!match) {
    return null;
  }

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);

  const date = new Date(
    Date.UTC(year, month - 1, day)
  );

  if (
    date.getUTCDate() !== day ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCFullYear() !== year
  ) {
    return null;
  }

  return [
    String(day).padStart(2, "0"),
    String(month).padStart(2, "0"),
    year
  ].join("-");
}

/* =========================================
   MAIN DATA EXTRACTION
========================================= */

function extractFinancialData(rawText) {
  const text = normalizeText(rawText);

  const businessName =
    extractBusinessName(text);

  const businessType = extractTextField(text, [
    "Business Type",
    "Organisation Type",
    "Organization Type",
    "Constitution of Business"
  ]);

  const annualTurnover = extractAmount(text, [
    "Annual Turnover",
    "GST Annual Turnover",
    "Total Annual Turnover",
    "Annual Business Turnover",
    "Gross Annual Turnover",
    "Total Turnover",
    "ITR Annual Turnover"
  ]);

  const annualBankCredits = extractAmount(text, [
    "Annual Bank Credits",
    "Total Bank Credits",
    "Total Annual Bank Credits",
    "Annual Credit Amount",
    "Total Credit Amount",
    "Total Credits",
    "Aggregate Bank Credits"
  ]);

  const annualNetIncome = extractAmount(text, [
    "Annual Net Income",
    "Net Annual Income",
    "Annual Net Profit",
    "Net Profit"
  ]);

  const financialYear =
    extractFinancialYear(text);

  const monthsCovered =
    extractMonthsCovered(text);

  const yearsCovered =
    extractYearsCovered(text);

  const registrationNumber =
    extractRegistrationNumber(text);

  const registrationDate =
    extractRegistrationDate(text);

  const enterpriseType = extractTextField(text, [
    "Enterprise Type",
    "Enterprise Classification",
    "MSME Classification"
  ]);

  const businessActivity = extractTextField(text, [
    "Business Activity",
    "Major Activity",
    "Nature of Business"
  ]);

  /* =========================================
     EXTRACTION EVIDENCE
  ========================================= */

  const evidence = {};

  const fields = {
    businessName,
    businessType,
    annualTurnover,
    annualBankCredits,
    annualNetIncome,
    financialYear,
    monthsCovered,
    yearsCovered,
    registrationNumber,
    registrationDate,
    enterpriseType,
    businessActivity
  };

  for (const [key, value] of Object.entries(fields)) {
    if (value !== null) {
      evidence[key] = value;
    }
  }

  /* =========================================
     EXTRACTION NOTES
  ========================================= */

  const notes = [];

  if (businessName !== null) {
    notes.push("Business name identified.");
  }

  if (annualTurnover !== null) {
    notes.push("Turnover extracted.");
  }

  if (annualBankCredits !== null) {
    notes.push("Bank credits extracted.");
  }

  if (annualNetIncome !== null) {
    notes.push("Net income extracted.");
  }

  if (financialYear !== null) {
    notes.push("Financial year identified.");
  }

  if (monthsCovered !== null) {
    notes.push("Bank statement coverage extracted.");
  }

  if (yearsCovered !== null) {
    notes.push("ITR coverage extracted.");
  }

  if (registrationNumber !== null) {
    notes.push("Registration reference extracted.");
  }

  if (registrationDate !== null) {
    notes.push("Registration date extracted.");
  }

  if (enterpriseType !== null) {
    notes.push("Enterprise classification identified.");
  }

  if (!text) {
    notes.push("No selectable text was available.");
  } else if (!notes.length) {
    notes.push(
      "No recognized financial fields found. Manual review required."
    );
  }

  notes.push(
    "Extracted information requires human verification."
  );

  return {
    businessName,
    businessType,
    annualTurnover,
    annualBankCredits,
    annualNetIncome,
    financialYear,
    monthsCovered,
    yearsCovered,

    registrationNumber,

    // Alias for future comparison compatibility
    udyamRegistrationNumber: registrationNumber,

    registrationDate,
    enterpriseType,
    businessActivity,

    evidence,

    notes: notes.join(" ")
  };
}

/* =========================================
   EXPORT FUNCTIONS
========================================= */

module.exports = {
  extractPDF,
  extractFinancialData
};
