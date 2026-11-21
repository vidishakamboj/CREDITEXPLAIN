
const PDFDocument = require("pdfkit");
const fs = require("fs");
const path = require("path");

const folder = path.join(__dirname, "data");
fs.mkdirSync(folder, { recursive: true });

function createPDF(filename, title, lines) {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument();
    const output = fs.createWriteStream(
      path.join(folder, filename)
    );

    pdf.pipe(output);
    pdf.fontSize(20).text(title);
    pdf.moveDown();

    lines.forEach(line => {
      pdf.fontSize(12).text(line);
      pdf.moveDown(0.5);
    });

    output.on("finish", resolve);
    output.on("error", reject);
    pdf.end();
  });
}

async function main() {
  await createPDF(
    "bank-correct.pdf",
    "SAMPLE BANK STATEMENT - SYNTHETIC",
    [
      "Business Name: Sunrise Bakery",
      "Financial Year: 2025-2026",
      "Bank Statement Months: 6",
      "Annual Bank Credits: 800000",
      "This document contains fictional demo data."
    ]
  );

  await createPDF(
    "gst-correct.pdf",
    "SAMPLE GST RETURN - SYNTHETIC",
    [
      "Business Name: Sunrise Bakery",
      "Financial Year: 2025-2026",
      "Annual Turnover: 1200000",
      "GSTIN: FAKE-DEMO-GST-001",
      "This document contains fictional demo data."
    ]
  );

  console.log("Both PDF files created successfully!");
}

main().catch(console.error);
