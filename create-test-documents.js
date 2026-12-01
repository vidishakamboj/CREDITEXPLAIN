
const PDFDocument = require("pdfkit");
const fs = require("fs");
const path = require("path");

const dataDir = path.join(__dirname, "data");

fs.mkdirSync(dataDir, { recursive: true });

function createPDF(filename, title, lines) {
  const doc = new PDFDocument({
    size: "A4",
    margin: 50
  });

  const stream = fs.createWriteStream(
    path.join(dataDir, filename)
  );

  doc.pipe(stream);

  doc.fontSize(22)
    .fillColor("#172554")
    .text(title, { align: "center" });

  doc.moveDown();

  doc.fontSize(12)
    .fillColor("red")
    .text("SYNTHETIC DOCUMENT - FOR TESTING ONLY", {
      align: "center"
    });

  doc.moveDown(2);

  doc.fillColor("black").fontSize(14);

  lines.forEach(line => {
    doc.text(line);
    doc.moveDown(0.7);
  });

  doc.moveDown(2);

  doc.fontSize(10)
    .fillColor("gray")
    .text(
      "This is a fictional document created for CREDITEXPLAIN demonstration. It is not an official government or financial document."
    );

  doc.end();

  stream.on("finish", () => {
    console.log("Created:", filename);
  });
}

// ITR SAMPLE
createPDF(
  "itr-sample.pdf",
  "Income Tax Return Summary",
  [
    "Business Name: Sunrise Bakery",
    "Business Type: Proprietorship",
    "Financial Year: 2025-2026",
    "Years Covered: 2",
    "ITR Years: 2",
    "Annual Turnover: INR 1200000",
    "Annual Net Income: INR 300000",
    "Document Status: Submitted for Review"
  ]
);

// UDYAM SAMPLE
createPDF(
  "udyam-sample.pdf",
  "Udyam Registration - Demo",
  [
    "Business Name: Sunrise Bakery",
    "Enterprise Type: Micro Enterprise",
    "Organisation Type: Proprietorship",
    "Business Activity: Food Manufacturing",
    "Registration Reference: DEMO-ONLY-001",
    "Registration Date: 01-04-2024",
    "Document Status: Submitted for Review"
  ]
);

// GST SAMPLE FOR IMAGE TESTING
createPDF(
  "gst-image-sample.pdf",
  "GST Return Summary",
  [
    "Business Name: Sunrise Bakery",
    "Financial Year: 2025-2026",
    "Annual Turnover: INR 1200000",
    "Document Status: Submitted for Review"
  ]
);
