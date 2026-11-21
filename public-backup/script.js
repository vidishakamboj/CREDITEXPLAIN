
document.addEventListener("DOMContentLoaded", () => {

  const get = (id) => document.getElementById(id);

  async function postJSON(url, data) {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(data)
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Request failed");
    }

    return result;
  }

  // ==========================================
  // 1. GENERATE READINESS REPORT
  // ==========================================

  const businessForm = get("businessForm");

  businessForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const output = get("report");
    const button = businessForm.querySelector(
      'button[type="submit"]'
    );

    const data = {
      businessName: get("businessName").value.trim(),
      businessType: get("businessType").value.trim(),
      loanAmount: Number(get("loanAmount").value),
      bankMonths: Number(get("bankMonths").value),
      itrYears: Number(get("itrYears").value),
      gstAvailable: get("gstAvailable").checked,
      udyamAvailable: get("udyamAvailable").checked
    };

    button.disabled = true;
    button.textContent = "Generating...";
    output.textContent = "Generating readiness report...";

    try {
      const result = await postJSON("/api/analyze", data);

      if (!Array.isArray(result.report)) {
        throw new Error("Invalid report response");
      }

      output.replaceChildren();

      const heading = document.createElement("h3");
      heading.textContent =
        `Business: ${result.businessName}`;
      output.appendChild(heading);

      const table = document.createElement("table");

      const header = document.createElement("tr");

      ["Document", "Status", "Reason"].forEach(label => {
        const th = document.createElement("th");
        th.textContent = label;
        header.appendChild(th);
      });

      table.appendChild(header);

      result.report.forEach(item => {
        const row = document.createElement("tr");

        [
          item.document,
          item.status,
          item.reason
        ].forEach(value => {
          const td = document.createElement("td");
          td.textContent = value ?? "Not available";
          row.appendChild(td);
        });

        table.appendChild(row);
      });

      output.appendChild(table);

      const note = document.createElement("p");
      note.textContent =
        result.disclaimer ||
        "Document readiness only. No loan decision.";
      output.appendChild(note);

    } catch (error) {
      console.error("Report Error:", error);
      output.textContent = "Error: " + error.message;

    } finally {
      button.disabled = false;
      button.textContent = "Generate Readiness Report";

      const section = get("reportSection") || output;

      section.scrollIntoView({
        behavior: "smooth",
        block: "start"
      });
    }
  });

  // ==========================================
  // 2. PDF UPLOAD AND EXTRACTION
  // ==========================================

  get("uploadForm").addEventListener("submit", async (event) => {
    event.preventDefault();

    const file = get("document").files[0];
    const output = get("uploadResult");

    if (!file) {
      output.textContent = "Please choose a PDF file.";
      return;
    }

    if (!file.name.toLowerCase().endsWith(".pdf")) {
      output.textContent = "Only PDF files are supported.";
      return;
    }

    const formData = new FormData();
    formData.append("document", file);

    output.textContent = "Uploading and extracting PDF...";

    try {
      const response = await fetch("/api/upload", {
        method: "POST",
        body: formData
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Upload failed");
      }

      output.textContent =
        `${result.message}
File: ${result.originalName}
Pages: ${result.pages}
Extracted: ${JSON.stringify(result.extracted)}`;

      const extracted = result.extracted || {};

      const isGST =
        Number.isFinite(extracted.annualTurnover);

      const isBank =
        Number.isFinite(extracted.annualBankCredits);

      const targetIds = [];

      if (isGST) targetIds.push("gstDocumentSelect");
      if (isBank) targetIds.push("bankDocumentSelect");

      targetIds.forEach(id => {
        const select = get(id);

        const option = document.createElement("option");
        option.value = result.fileId;
        option.textContent = result.originalName;

        select.appendChild(option);
        select.value = result.fileId;
      });

      if (!isGST && !isBank) {
        output.textContent +=
          "\nFinancial fields not detected. Manual review required.";
      }

    } catch (error) {
      console.error("Upload Error:", error);
      output.textContent = "Error: " + error.message;
    }
  });

  // ==========================================
  // 3. GST VS BANK CONSISTENCY CHECK
  // ==========================================

  get("compareFinancials").addEventListener("click", async () => {

    const gstFileId = get("gstDocumentSelect").value;
    const bankFileId = get("bankDocumentSelect").value;
    const output = get("comparisonResult");

    if (!gstFileId || !bankFileId) {
      output.textContent =
        "Please upload and select both GST and Bank PDFs.";
      return;
    }

    if (gstFileId === bankFileId) {
      output.textContent =
        "Please select two different documents.";
      return;
    }

    output.textContent = "Comparing financial data...";

    try {
      const result = await postJSON(
        "/api/compare-financials",
        { gstFileId, bankFileId }
      );

      output.replaceChildren();

      const heading = document.createElement("h3");
      heading.textContent = "Status: " + result.status;
      output.appendChild(heading);

      const details = [
        ["GST Turnover", result.gstTurnover],
        ["Bank Credits", result.bankCredits],
        ["Financial Year", result.financialYear],
        ["Difference", result.differencePercent == null
          ? "Not available"
          : result.differencePercent + "%"],
        ["Reason", result.reason],
        ["Evidence", (result.evidence || []).join(", ")]
      ];

      details.forEach(([label, value]) => {
        const p = document.createElement("p");
        p.textContent =
          `${label}: ${value ?? "Not available"}`;
        output.appendChild(p);
      });

      const note = document.createElement("p");
      note.textContent =
        "Human verification required. This is not a loan decision.";
      output.appendChild(note);

    } catch (error) {
      console.error("Comparison Error:", error);
      output.textContent = "Error: " + error.message;
    }
  });

  // ==========================================
  // 4. LOAN OFFICER REVIEW
  // ==========================================

  get("saveReview").addEventListener("click", async () => {

    const status = get("reviewStatus").value;
    const comments = get("comments").value;
    const output = get("reviewResult");

    output.textContent = "Saving review...";

    try {
      const result = await postJSON("/api/review", {
        status,
        comments
      });

      output.textContent =
        result.message || "Review submitted.";

    } catch (error) {
      console.error("Review Error:", error);
      output.textContent = "Error: " + error.message;
    }
  });

});
