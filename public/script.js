
document.addEventListener("DOMContentLoaded", () => {
  const $ = id => document.getElementById(id);

  let dashboard = null;

  const money = value =>
    value === null || value === undefined
      ? "Not available"
      : "₹" + Number(value).toLocaleString("en-IN");

  const dateText = value =>
    value
      ? new Date(value).toLocaleString("en-IN")
      : "-";

  const showMessage = (id, message, error = false) => {
    const element = $(id);
    element.textContent = message;
    element.className = "message " +
      (error ? "error-message" : "success-message");
  };

  async function request(url, options = {}) {
    const response = await fetch(url, options);
    let data;

    try {
      data = await response.json();
    } catch {
      throw new Error("Server returned an invalid response");
    }

    if (!response.ok) {
      throw new Error(data.error || "Request failed");
    }

    return data;
  }

  function postJSON(url, body) {
    return request(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });
  }

  function makeCell(row, value) {
    const cell = document.createElement("td");
    cell.textContent = value ?? "-";
    row.appendChild(cell);
    return cell;
  }

  function makeStatus(value) {
    const span = document.createElement("span");

    const classes = {
  Present: "status-verified",
  Verified: "status-verified",
  Missing: "status-missing",
  "Needs Review": "status-review",
  Inconsistent: "status-inconsistent",
  "Needs Correction": "status-correction"
};
    span.className =
      "status " + (classes[value] || "status-review");
    span.textContent = value || "Needs Review";

    return span;
  }

  function makeEmptyRow(tbody, columns, text) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = columns;
    cell.className = "empty";
    cell.textContent = text;
    row.appendChild(cell);
    tbody.appendChild(row);
  }

  function setOptions(select, documents, placeholder) {
    const selected = select.value;
    select.replaceChildren();

    if (!documents.length) {
      const option = new Option(placeholder, "");
      select.add(option);
      return;
    }

    documents.forEach(doc => {
      const option = new Option(
        doc.originalName,
        doc.fileId
      );
      select.add(option);
    });

    if (documents.some(doc => doc.fileId === selected)) {
      select.value = selected;
    }
  }

  function renderStats(data) {
    const stats = data.stats;

    $("welcomeBusiness").textContent =
      data.business?.businessName ||
      "Your Business Workspace";

    $("lenderName").textContent =
      data.lender || "Demo lender checklist";

    $("totalDocuments").textContent =
      stats.totalRequired;

    $("uploadedDocuments").textContent =
      stats.uploaded;

    $("verifiedDocuments").textContent =
      stats.verified;

    $("attentionDocuments").textContent =
      stats.missing + stats.needsReview;

    $("progressValue").textContent =
      stats.progress + "%";

    $("progressBar").style.width =
      stats.progress + "%";

    $("progressDescription").textContent =
      `${stats.verified} of ${stats.totalRequired} required document types verified by an officer.`;
  }

  function renderDocuments(data) {
    const tbody = $("documentHistory");
    tbody.replaceChildren();

    if (!data.documents.length) {
      makeEmptyRow(
        tbody,
        5,
        "No documents uploaded yet."
      );
    }

    data.documents.forEach(doc => {
      const row = document.createElement("tr");

      makeCell(row, doc.originalName);
      makeCell(row, doc.typeName);

      let evidence = "No financial values extracted";

      if (
  doc.type === "gst" &&
  typeof doc.extracted?.annualTurnover === "number"
) {
        evidence =
          "Turnover: " + money(doc.extracted.annualTurnover);
      }

      if (
  doc.type === "bank" &&
  typeof doc.extracted?.annualBankCredits === "number"
) {
        evidence =
          "Credits: " + money(doc.extracted.annualBankCredits);
      }

      if (doc.extracted.financialYear) {
        evidence +=
          " | FY: " + doc.extracted.financialYear;
      }

      makeCell(row, evidence);

      const statusCell = document.createElement("td");
      statusCell.appendChild(
        makeStatus(
          doc.review?.status || "Needs Review"
        )
      );
      row.appendChild(statusCell);

      makeCell(row, dateText(doc.uploadedAt));
      tbody.appendChild(row);
    });

    setOptions(
      $("gstDocumentSelect"),
      data.documents.filter(doc => doc.type === "gst"),
      "Upload a GST PDF first"
    );

    setOptions(
      $("bankDocumentSelect"),
      data.documents.filter(doc => doc.type === "bank"),
      "Upload a Bank PDF first"
    );

    setOptions(
      $("reviewDocument"),
      data.documents,
      "Upload a document first"
    );
  }

  function renderReadiness(data) {
    const tbody = $("readinessBody");
    tbody.replaceChildren();

    data.report.forEach(item => {
      const row = document.createElement("tr");

      makeCell(row, item.name);

      const statusCell = document.createElement("td");
      statusCell.appendChild(makeStatus(item.status));
      row.appendChild(statusCell);

      const evidence =
        item.evidence.length
          ? " | Evidence: " + item.evidence.join(", ")
          : "";

      makeCell(row, item.reason + evidence);
      tbody.appendChild(row);
    });
  }

  function renderReviews(data) {
    const tbody = $("reviewHistory");
    tbody.replaceChildren();

    if (!data.reviews.length) {
      makeEmptyRow(
        tbody,
        5,
        "No officer reviews recorded yet."
      );
    }

    data.reviews.forEach(review => {
      const row = document.createElement("tr");

      makeCell(row, review.documentName);
      makeCell(row, review.officerName);

      const statusCell = document.createElement("td");
      statusCell.appendChild(makeStatus(review.status));
      row.appendChild(statusCell);

      makeCell(row, review.comments || "-");
      makeCell(row, dateText(review.reviewedAt));

      tbody.appendChild(row);
    });
  }

  function renderComparison(result) {
    const container = $("comparisonResult");
    container.replaceChildren();

    const heading = document.createElement("h3");
    heading.textContent = "Comparison Result";
    container.appendChild(heading);

    container.appendChild(makeStatus(result.status));

    const metrics = [
      ["GST Turnover", money(result.gstTurnover)],
      ["Bank Credits", money(result.bankCredits)],
      ["Financial Year", result.financialYear || "Not available"],
      [
        "Difference",
        result.differencePercent === undefined
          ? "Not available"
          : result.differencePercent + "%"
      ]
    ];

    const grid = document.createElement("div");
    grid.className = "result-grid";

    metrics.forEach(([label, value]) => {
      const box = document.createElement("div");
      box.className = "result-metric";

      const small = document.createElement("small");
      small.textContent = label;

      const strong = document.createElement("strong");
      strong.textContent = value;

      box.append(small, strong);
      grid.appendChild(box);
    });

    container.appendChild(grid);

    const reason = document.createElement("p");
    reason.textContent = "Reason: " + result.reason;
    container.appendChild(reason);

    const evidence = document.createElement("p");
    evidence.textContent =
      "Evidence: " +
      (result.evidence?.join(", ") || "Not available");
    container.appendChild(evidence);

    const disclaimer = document.createElement("p");
    disclaimer.className = "muted";
    disclaimer.textContent =
      "Human verification required. This is not a loan decision.";
    container.appendChild(disclaimer);
  }

  function renderBusinessForm(business) {
    if (!business) return;

    $("businessName").value = business.businessName || "";
    $("businessType").value =
      business.businessType || "Proprietorship";
    $("loanAmount").value = business.loanAmount || "";
    $("bankMonths").value = business.bankMonths ?? 0;
    $("itrYears").value = business.itrYears ?? 0;
    $("gstAvailable").checked =
      business.gstAvailable === true;
    $("udyamAvailable").checked =
      business.udyamAvailable === true;
  }

  function renderDashboard(data) {
    dashboard = data;

    renderStats(data);
    renderDocuments(data);
    renderReadiness(data);
    renderReviews(data);

    if (data.business) {
      renderBusinessForm(data.business);
    }

    if (data.comparison.evidence?.length === 2) {
      renderComparison(data.comparison);
    }
  }

  async function refreshDashboard() {
    const data = await request("/api/dashboard");
    renderDashboard(data);
  }

  $("businessForm").addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      const payload = {
        businessName: $("businessName").value,
        businessType: $("businessType").value,
        loanAmount: Number($("loanAmount").value),
        bankMonths: Number($("bankMonths").value),
        itrYears: Number($("itrYears").value),
        gstAvailable: $("gstAvailable").checked,
        udyamAvailable: $("udyamAvailable").checked
      };

      try {
        const data = await postJSON(
          "/api/analyze",
          payload
        );

        renderDashboard(data);

        showMessage(
          "businessMessage",
          "Business profile saved. Readiness report updated."
        );
      } catch (error) {
        showMessage(
          "businessMessage",
          error.message,
          true
        );
      }
    }
  );

  $("uploadForm").addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      const file = $("document").files[0];
      const documentType = $("documentType").value;

      if (!file) {
        showMessage(
          "uploadResult",
          "Please select a PDF",
          true
        );
        return;
      }

      const formData = new FormData();
      formData.append("document", file);
      formData.append("documentType", documentType);

      const button =
        $("uploadForm").querySelector("button");

      button.disabled = true;
      button.textContent = "Analyzing...";

      try {
        const data = await request("/api/upload", {
          method: "POST",
          body: formData
        });

        renderDashboard(data.dashboard);

        showMessage(
          "uploadResult",
          `${data.document.originalName} uploaded successfully.`
        );

        $("document").value = "";
      } catch (error) {
        showMessage(
          "uploadResult",
          error.message,
          true
        );
      } finally {
        button.disabled = false;
        button.textContent = "Upload & Analyze";
      }
    }
  );

  $("compareFinancials").addEventListener(
    "click",
    async () => {
      const gstFileId =
        $("gstDocumentSelect").value;

      const bankFileId =
        $("bankDocumentSelect").value;

      if (!gstFileId || !bankFileId) {
        $("comparisonResult").textContent =
          "Upload both GST and Bank PDFs first.";
        return;
      }

      try {
        const result = await postJSON(
          "/api/compare-financials",
          { gstFileId, bankFileId }
        );

        renderComparison(result);
      } catch (error) {
        $("comparisonResult").textContent =
          "Error: " + error.message;
      }
    }
  );

  $("reviewForm").addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      const payload = {
        officerName: $("officerName").value,
        fileId: $("reviewDocument").value,
        status: $("reviewStatus").value,
        comments: $("comments").value
      };

      if (!payload.fileId) {
        showMessage(
          "reviewResult",
          "Upload a document first.",
          true
        );
        return;
      }

      try {
        const data = await postJSON(
          "/api/review",
          payload
        );

        renderDashboard(data.dashboard);

        showMessage(
          "reviewResult",
          "Officer review saved successfully."
        );

        $("comments").value = "";
      } catch (error) {
        showMessage(
          "reviewResult",
          error.message,
          true
        );
      }
    }
  );

  document.querySelectorAll(".nav-link")
    .forEach(link => {
      link.addEventListener("click", () => {
        document.querySelectorAll(".nav-link")
          .forEach(item => item.classList.remove("active"));

        link.classList.add("active");
      });
    });

  refreshDashboard().catch(error => {
    console.error(error);
    alert("Dashboard loading failed: " + error.message);
  });
});
