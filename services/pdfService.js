
const fs = require("fs/promises");
const pdfParse = require("pdf-parse");

async function extractPDF(filePath) {
  const buffer = await fs.readFile(filePath);
  const result = await pdfParse(buffer);

  console.log("EXTRACTED PDF TEXT:", result.text);

  return {
    text: result.text || "",
    pages: result.numpages || 0
  };
}

function extractAmount(text, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const pattern = new RegExp(
    escaped + "\\s*[:\\-]?\\s*(?:INR|Rs\\.?|₹)?\\s*([\\d,]+(?:\\.\\d{1,2})?)",
    "i"
  );

  const match = text.match(pattern);

  if (!match) return null;

  return Number(match[1].replace(/,/g, ""));
}

function extractFinancialData(text) {
  const yearMatch = text.match(
    /Financial\s*Year\s*[:\-]?\s*(\d{4}\s*[-–]\s*\d{4})/i
  );

  return {
    businessName:
      text.match(/Business\s*Name\s*:\s*([^\r\n]+)/i)?.[1]?.trim() || null,

    annualTurnover: extractAmount(text, "Annual Turnover"),

    annualBankCredits:
      extractAmount(text, "Annual Bank Credits") ??
      extractAmount(text, "Total Bank Credits"),

    financialYear: yearMatch
      ? yearMatch[1].replace(/\s/g, "").replace("–", "-")
      : null
  };
}

module.exports = {
  extractPDF,
  extractFinancialData
};
