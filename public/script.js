
document.addEventListener("DOMContentLoaded", () => {

  const $ = id => document.getElementById(id);

  let dashboard = null;

  /* =========================================
     WORKSPACE PAGE NAVIGATION
  ========================================= */

  const pageDetails = {
    dashboard: {
      title: "Loan Readiness Dashboard",
      description:
        "Document checks, evidence and human review in one place."
    },

    business: {
      title: "Business Profile",
      description:
        "Manage your business information and loan requirements."
    },

    documents: {
      title: "Document Management",
      description:
        "Upload and analyze your financial documents."
    },

    comparison: {
      title: "Financial Consistency Check",
      description:
        "Compare GST turnover and bank statement credits."
    },

    readiness: {
      title: "Loan Readiness Report",
      description:
        "Review missing documents, evidence and required corrections."
    },

    officer: {
      title: "Loan Officer Review",
      description:
        "Manage human verification and document review history."
    },

    multimodal: {
      title: "Audio & AI Assistant",
      description:
        "Access audio transcription, lender requirements and owner guidance."
    }
  };

  const pageIds = Object.keys(pageDetails);

  function showPage(pageId) {

    if (!pageIds.includes(pageId)) {
      pageId = "dashboard";
    }

    pageIds.forEach(id => {

      const section = $(id);

      if (!section) return;

      const isActive = id === pageId;

      section.classList.remove(
        "active",
        "active-page",
        "page-active",
        "active-section",
        "is-active"
      );

      section.hidden = !isActive;

      section.classList.toggle(
        "active-page",
        isActive
      );

      section.style.setProperty(
        "display",
        isActive ? "block" : "none",
        "important"
      );
    });

    document.querySelectorAll(".nav-link")
      .forEach(link => {

        const target = link
          .getAttribute("href")
          ?.replace("#", "");

        const active = target === pageId;

        link.classList.toggle("active", active);

        if (active) {
          link.setAttribute("aria-current", "page");
        } else {
          link.removeAttribute("aria-current");
        }
      });

    const heading =
      document.querySelector(".topbar h1");

    const description =
      document.querySelector(".topbar p");

    if (heading) {
      heading.textContent =
        pageDetails[pageId].title;
    }

    if (description) {
      description.textContent =
        pageDetails[pageId].description;
    }

    document.title =
      `CREDITEXPLAIN | ${pageDetails[pageId].title}`;

    window.scrollTo({
      top: 0,
      behavior: "instant"
    });
  }

  function navigateTo(pageId) {

    if (!pageIds.includes(pageId)) {
      pageId = "dashboard";
    }

    if (window.location.hash !== `#${pageId}`) {

      window.history.pushState(
        null,
        "",
        `#${pageId}`
      );
    }

    showPage(pageId);
  }

  document.addEventListener("click", event => {

    const link = event.target.closest(
      'a[href^="#"]'
    );

    if (!link) return;

    const pageId = link
      .getAttribute("href")
      .replace("#", "");

    if (!pageIds.includes(pageId)) return;

    event.preventDefault();

    navigateTo(pageId);
  });

  function restorePage() {

    const pageId =
      window.location.hash.replace("#", "");

    showPage(
      pageIds.includes(pageId)
        ? pageId
        : "dashboard"
    );
  }

  window.addEventListener(
    "hashchange",
    restorePage
  );

  window.addEventListener(
    "popstate",
    restorePage
  );

  restorePage();

  /* =========================================
     HELPER FUNCTIONS
  ========================================= */

  function setText(id, value) {

    const element = $(id);

    if (element) {
      element.textContent = value ?? "";
    }
  }

  function money(value) {

    if (
      value === null ||
      value === undefined ||
      value === ""
    ) {
      return "Not available";
    }

    const number = Number(value);

    if (!Number.isFinite(number)) {
      return "Not available";
    }

    return "₹" + number.toLocaleString("en-IN");
  }

  function dateText(value) {

    if (!value) return "-";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "-";
    }

    return date.toLocaleString("en-IN");
  }

  function showMessage(
    id,
    message,
    error = false
  ) {

    const element = $(id);

    if (!element) return;

    element.textContent = message;

    element.className =
      "message " +
      (
        error
          ? "error-message"
          : "success-message"
      );
  }

  function setLoading(
    button,
    loading,
    loadingText,
    normalText
  ) {

    if (!button) return;

    button.disabled = loading;

    button.textContent =
      loading ? loadingText : normalText;
  }

  /* =========================================
     API REQUEST HANDLER
  ========================================= */

  async function request(url, options = {}) {

    let response;

    try {

      response = await fetch(url, {
        cache: "no-store",
        ...options
      });

    } catch (error) {

      throw new Error(
        "Cannot connect to the server. Make sure Node.js is running."
      );
    }

    let data;

    try {

      data = await response.json();

    } catch {

      throw new Error(
        `Invalid server response (${response.status}). Check the API route.`
      );
    }

    if (!response.ok) {

      throw new Error(
        data.error ||
        data.message ||
        `Request failed (${response.status})`
      );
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

  /* =========================================
     TABLE HELPERS
  ========================================= */

  function makeCell(row, value) {

    const cell = document.createElement("td");

    cell.textContent = value ?? "-";

    row.appendChild(cell);

    return cell;
  }

  function makeStatus(value) {

    const span = document.createElement("span");

    const classes = {

      "Present": "status-present",

      "Verified": "status-verified",

      "Missing": "status-missing",

      "Needs Review": "status-review",

      "Inconsistent": "status-inconsistent",

      "Needs Correction": "status-correction",

      "Uploaded": "status-uploaded",

      "Pending": "status-pending"
    };

    span.className =
      "status " +
      (classes[value] || "status-review");

    span.textContent =
      value || "Needs Review";

    return span;
  }

  function makeEmptyRow(
    tbody,
    columns,
    text
  ) {

    if (!tbody) return;

    const row = document.createElement("tr");

    const cell = document.createElement("td");

    cell.colSpan = columns;

    cell.className = "empty";

    cell.textContent = text;

    row.appendChild(cell);

    tbody.appendChild(row);
  }

  /* =========================================
     DOCUMENT TYPE MANAGEMENT
  ========================================= */

  const documentTypes = [

    {
      id: "gst",
      name: "GST Return Summary"
    },

    {
      id: "bank",
      name: "Bank Statements"
    },

    {
      id: "itr",
      name: "Income Tax Returns"
    },

    {
      id: "udyam",
      name: "Udyam Registration"
    }
  ];

  function initializeDocumentTypes() {

    const select = $("documentType");

    if (!select) return;

    const previousValue = select.value;

    select.replaceChildren();

    documentTypes.forEach(type => {

      select.add(
        new Option(type.name, type.id)
      );
    });

    select.value = documentTypes.some(
      type => type.id === previousValue
    )
      ? previousValue
      : "gst";
  }

  function selectDocumentType(type) {

    const validType = documentTypes.some(
      item => item.id === type
    );

    if (!validType) return;

    if ($("documentType")) {
      $("documentType").value = type;
    }

    document.querySelectorAll(
      "[data-document-type], [data-doc-type]"
    ).forEach(element => {

      const value =
        element.dataset.documentType ||
        element.dataset.docType;

      element.classList.toggle(
        "active",
        value === type
      );
    });

    navigateTo("documents");
  }

  document.addEventListener("click", event => {

    const button = event.target.closest(
      "[data-document-type], [data-doc-type]"
    );

    if (!button) return;

    const type =
      button.dataset.documentType ||
      button.dataset.docType;

    if (!documentTypes.some(item => item.id === type)) {
      return;
    }

    event.preventDefault();

    selectDocumentType(type);
  });

  $("documentType")?.addEventListener(
    "change",
    event => {

      const type = event.target.value;

      document.querySelectorAll(
        "[data-document-type], [data-doc-type]"
      ).forEach(element => {

        const value =
          element.dataset.documentType ||
          element.dataset.docType;

        element.classList.toggle(
          "active",
          value === type
        );
      });
    }
  );

  initializeDocumentTypes();

  function getDocumentType(doc) {

    const raw = String(
      doc.type ||
      doc.documentType ||
      doc.typeName ||
      ""
    ).trim().toLowerCase();

    const aliases = {

      "gst": "gst",

      "gst return summary": "gst",

      "gst return": "gst",

      "bank": "bank",

      "bank statement": "bank",

      "bank statements": "bank",

      "itr": "itr",

      "income tax return": "itr",

      "income tax returns": "itr",

      "udyam": "udyam",

      "udyam registration": "udyam"
    };

    return aliases[raw] || raw;
  }

  function getDocumentName(doc) {

    return (
      doc.originalName ||
      doc.fileName ||
      doc.filename ||
      "Uploaded document"
    );
  }

  function setOptions(
    select,
    documents,
    placeholder
  ) {

    if (!select) return;

    const previousValue = select.value;

    const validDocuments = documents.filter(
      doc => doc.fileId
    );

    select.replaceChildren();

    if (!validDocuments.length) {

      select.add(
        new Option(placeholder, "")
      );

      select.disabled = true;

      return;
    }

    select.disabled = false;

    select.add(
      new Option("Select a document", "")
    );

    validDocuments.forEach(doc => {

      const name = getDocumentName(doc);

      const year = doc.extracted?.financialYear;

      const label = year
        ? `${name} (${year})`
        : name;

      select.add(
        new Option(
          label,
          String(doc.fileId)
        )
      );
    });

    const previousExists =
      validDocuments.some(
        doc => String(doc.fileId) === previousValue
      );

    select.value = previousExists
      ? previousValue
      : String(validDocuments[0].fileId);
  }

  /* =========================================
     DASHBOARD STATISTICS
  ========================================= */

  function renderStats(data) {

    const stats = data.stats || {};

    const total = Number(
      stats.totalRequired ?? 0
    );

    const uploaded = Number(
      stats.uploaded ?? 0
    );

    const verified = Number(
      stats.verified ?? 0
    );

    const missing = Number(
      stats.missing ?? 0
    );

    const needsReview = Number(
      stats.needsReview ?? 0
    );

    const rawProgress = Number(
      stats.progress ??
      (total ? verified / total * 100 : 0)
    );

    const progress = Number.isFinite(rawProgress)
      ? Math.max(0, Math.min(100, rawProgress))
      : 0;

    setText(
      "welcomeBusiness",
      data.business?.businessName ||
      "Your Business Workspace"
    );

    setText(
      "lenderName",
      data.lender ||
      data.checklist?.lender ||
      "Demo Small Business Lender"
    );

    setText("totalDocuments", total);

    setText("uploadedDocuments", uploaded);

    setText("verifiedDocuments", verified);

    setText(
      "attentionDocuments",
      missing + needsReview
    );

    setText(
      "progressValue",
      `${Math.round(progress)}%`
    );

    if ($("progressBar")) {

      $("progressBar").style.width =
        `${progress}%`;
    }

    setText(
      "progressDescription",
      `${verified} of ${total} required document types verified by an officer.`
    );
  }

  /* =========================================
     DOCUMENT HISTORY
  ========================================= */

  function renderDocuments(data) {

    const documents = Array.isArray(data.documents)
      ? data.documents
      : [];

    const tbody = $("documentHistory");

    if (tbody) {

      tbody.replaceChildren();

      if (!documents.length) {

        makeEmptyRow(
          tbody,
          5,
          "No documents uploaded yet."
        );
      }

      documents.forEach(doc => {

        const row =
          document.createElement("tr");

        const type = getDocumentType(doc);

        const extracted =
          doc.extracted || {};

        const typeName =
          doc.typeName ||
          documentTypes.find(
            item => item.id === type
          )?.name ||
          type;

        makeCell(
          row,
          getDocumentName(doc)
        );

        makeCell(row, typeName);

        const evidence = [];

        if (
          type === "gst" &&
          extracted.annualTurnover != null
        ) {

          evidence.push(
            "Turnover: " +
            money(extracted.annualTurnover)
          );
        }

        if (
          type === "bank" &&
          extracted.annualBankCredits != null
        ) {

          evidence.push(
            "Credits: " +
            money(extracted.annualBankCredits)
          );
        }

        if (
          type === "bank" &&
          extracted.statementMonths != null
        ) {

          evidence.push(
            `Months: ${extracted.statementMonths}`
          );
        }

        if (
          type === "itr" &&
          extracted.itrYears != null
        ) {

          evidence.push(
            `ITR Years: ${extracted.itrYears}`
          );
        }

        if (extracted.financialYear) {

          evidence.push(
            "FY: " + extracted.financialYear
          );
        }

        if (extracted.businessName) {

          evidence.push(
            "Business: " +
            extracted.businessName
          );
        }

        makeCell(
          row,
          evidence.length
            ? evidence.join(" | ")
            : "No financial values extracted"
        );

        const statusCell =
          document.createElement("td");

        statusCell.appendChild(

          makeStatus(
            doc.review?.status ||
            "Needs Review"
          )
        );

        row.appendChild(statusCell);

        makeCell(
          row,
          dateText(doc.uploadedAt)
        );

        tbody.appendChild(row);
      });
    }

    /* GST documents */

    setOptions(

      $("gstDocumentSelect"),

      documents.filter(
        doc => getDocumentType(doc) === "gst"
      ),

      "Upload a GST document first"
    );

    /* Bank documents */

    setOptions(

      $("bankDocumentSelect"),

      documents.filter(
        doc => getDocumentType(doc) === "bank"
      ),

      "Upload a Bank Statement first"
    );

     /* ITR documents */

setOptions(
  $("itrDocumentSelect"),

  documents.filter(
    doc => getDocumentType(doc) === "itr"
  ),

  "Upload an ITR document first"
);

/* Udyam documents */

setOptions(
  $("udyamDocumentSelect"),

  documents.filter(
    doc => getDocumentType(doc) === "udyam"
  ),

  "Upload a Udyam document first"
);

    /* Officer review documents */

    setOptions(

      $("reviewDocument"),

      documents,

      "Upload a document first"
    );
  }

  /* =========================================
     READINESS REPORT
  ========================================= */

  function renderReadiness(data) {

    const tbody = $("readinessBody");

    if (!tbody) return;

    tbody.replaceChildren();

    const report = Array.isArray(data.report)
      ? data.report
      : [];

    if (!report.length) {

      makeEmptyRow(
        tbody,
        3,
        "Save your business profile to generate a report."
      );

      return;
    }

    report.forEach(item => {

      const row = document.createElement("tr");

      makeCell(row, item.name);

      const statusCell =
        document.createElement("td");

      statusCell.appendChild(
        makeStatus(item.status)
      );

      row.appendChild(statusCell);

      const evidence = Array.isArray(item.evidence)
        ? item.evidence.join(", ")
        : item.evidence || "";

      const reason =
        item.reason || "Review required.";

      makeCell(

        row,

        reason +
        (
          evidence
            ? " | Evidence: " + evidence
            : ""
        )
      );

      tbody.appendChild(row);
    });
  }

  /* =========================================
     OFFICER REVIEW HISTORY
  ========================================= */

  function renderReviews(data) {

    const tbody = $("reviewHistory");

    if (!tbody) return;

    tbody.replaceChildren();

    const reviews = Array.isArray(data.reviews)
      ? data.reviews
      : [];

    if (!reviews.length) {

      makeEmptyRow(
        tbody,
        5,
        "No officer reviews recorded yet."
      );

      return;
    }

    reviews.forEach(review => {

      const row = document.createElement("tr");

      makeCell(
        row,
        review.documentName
      );

      makeCell(
        row,
        review.officerName
      );

      const statusCell =
        document.createElement("td");

      statusCell.appendChild(
        makeStatus(review.status)
      );

      row.appendChild(statusCell);

      makeCell(
        row,
        review.comments || "-"
      );

      makeCell(
        row,
        dateText(review.reviewedAt)
      );

      tbody.appendChild(row);
    });
  }

  /* =========================================
     FINANCIAL COMPARISON RESULTS
  ========================================= */

  function renderComparison(result) {

    const container = $("comparisonResult");

    if (!container || !result) return;

    container.replaceChildren();

    const heading =
      document.createElement("h3");

    heading.textContent =
      "Financial Comparison Result";

    container.appendChild(heading);

    container.appendChild(
      makeStatus(result.status)
    );

    const difference =
      result.differencePercent;

    const threshold =
      result.thresholdPercent;

    const metrics = [

      [
        "GST Turnover",
        money(result.gstTurnover)
      ],

      [
        "Bank Credits",
        money(result.bankCredits)
      ],

      [
        "Financial Year",
        result.financialYear ||
        "Not available"
      ],

      [
        "Difference",
        difference == null
          ? "Not available"
          : `${difference}%`
      ],

      [
        "Configured Threshold",
        threshold == null
          ? "Not available"
          : `${threshold}%`
      ],

      [
        "Review Status",
        result.status || "Needs Review"
      ]
    ];

    const grid =
      document.createElement("div");

    grid.className = "result-grid";

    metrics.forEach(([label, value]) => {

      const box =
        document.createElement("div");

      box.className = "result-metric";

      const small =
        document.createElement("small");

      small.textContent = label;

      const strong =
        document.createElement("strong");

      strong.textContent = value;

      box.append(small, strong);

      grid.appendChild(box);
    });

    container.appendChild(grid);

    const reason =
      document.createElement("p");

    reason.textContent =
      "Reason: " +
      (result.reason || "Human review required.");

    container.appendChild(reason);

    const evidence =
      document.createElement("p");

    const evidenceText =
      Array.isArray(result.evidence)
        ? result.evidence.join(", ")
        : result.evidence;

    evidence.textContent =
      "Evidence: " +
      (evidenceText || "Not available");

    container.appendChild(evidence);

    const nextStep =
      document.createElement("p");

    if (result.status === "Inconsistent") {

      nextStep.textContent =
        "Next step: Ask the business owner to explain the difference and provide supporting documents.";

    } else {

      nextStep.textContent =
        "Next step: Submit the available evidence for human verification.";
    }

    container.appendChild(nextStep);

    const disclaimer =
      document.createElement("p");

    disclaimer.className = "muted";

    disclaimer.textContent =
      "Financial consistency checking only. This is not a loan approval or eligibility decision.";

    container.appendChild(disclaimer);
  }

  /* =========================================
     BUSINESS PROFILE
  ========================================= */

  function renderBusinessForm(business) {

    if (!business) return;

    const fields = {

      businessName:
        business.businessName || "",

      businessType:
        business.businessType ||
        "Proprietorship",

      loanAmount:
        business.loanAmount ?? "",

      bankMonths:
        business.bankMonths ?? 0,

      itrYears:
        business.itrYears ?? 0
    };

    Object.entries(fields).forEach(
      ([id, value]) => {

        if ($(id)) {
          $(id).value = value;
        }
      }
    );

    if ($("gstAvailable")) {

      $("gstAvailable").checked =
        business.gstAvailable === true;
    }

    if ($("udyamAvailable")) {

      $("udyamAvailable").checked =
        business.udyamAvailable === true;
    }
  }

  /* =========================================
     RENDER COMPLETE DASHBOARD
  ========================================= */

  function renderDashboard(
    data,
    updateBusinessForm = false
  ) {

    if (!data || typeof data !== "object") {

      throw new Error(
        "Dashboard data is missing."
      );
    }

    dashboard = data;

    renderStats(data);

    renderDocuments(data);

    renderReadiness(data);

    renderReviews(data);

    if (updateBusinessForm && data.business) {

      renderBusinessForm(data.business);
    }

    if (
      data.comparison &&
      data.comparison.status &&
      data.comparison.evidence?.length
    ) {

      renderComparison(data.comparison);

    } else {

      setText(
        "comparisonResult",
        "Select GST and Bank documents to compare financial data."
      );
    }
  }

  async function refreshDashboard(
    updateBusinessForm = false
  ) {

    const data = await request(
      "/api/dashboard"
    );

    renderDashboard(
      data.dashboard || data,
      updateBusinessForm
    );

    return data.dashboard || data;
  }

  /* =========================================
     SAVE BUSINESS PROFILE
  ========================================= */

  $("businessForm")?.addEventListener(

    "submit",

    async event => {

      event.preventDefault();

      const button =
        event.currentTarget.querySelector(
          'button[type="submit"]'
        );

      const normalText =
        "Save Business & Generate Report";

      const payload = {

        businessName:
          $("businessName").value.trim(),

        businessType:
          $("businessType").value,

        loanAmount:
          Number($("loanAmount").value),

        bankMonths:
          Number($("bankMonths").value),

        itrYears:
          Number($("itrYears").value),

        gstAvailable:
          $("gstAvailable").checked,

        udyamAvailable:
          $("udyamAvailable").checked
      };

      if (!payload.businessName) {

        showMessage(
          "businessMessage",
          "Please enter your business name.",
          true
        );

        return;
      }

      if (
        !Number.isFinite(payload.loanAmount) ||
        payload.loanAmount <= 0
      ) {

        showMessage(
          "businessMessage",
          "Enter a valid loan amount.",
          true
        );

        return;
      }

      if (
        !Number.isInteger(payload.bankMonths) ||
        payload.bankMonths < 0 ||
        payload.bankMonths > 120 ||
        !Number.isInteger(payload.itrYears) ||
        payload.itrYears < 0 ||
        payload.itrYears > 20
      ) {

        showMessage(
          "businessMessage",
          "Enter valid bank statement months and ITR years.",
          true
        );

        return;
      }

      setLoading(
        button,
        true,
        "Saving...",
        normalText
      );

      try {

        await postJSON(
          "/api/analyze",
          payload
        );

        await refreshDashboard(true);

        showMessage(
          "businessMessage",
          "Business profile saved. Readiness report updated."
        );

        navigateTo("readiness");

      } catch (error) {

        showMessage(
          "businessMessage",
          error.message,
          true
        );

      } finally {

        setLoading(
          button,
          false,
          "",
          normalText
        );
      }
    }
  );

  /* =========================================
     DOCUMENT UPLOAD
  ========================================= */

  $("uploadForm")?.addEventListener(

    "submit",

    async event => {

      event.preventDefault();

      const file = $("document")?.files[0];

      const documentType =
        $("documentType")?.value;

      if (!file) {

        showMessage(
          "uploadResult",
          "Please select a financial document.",
          true
        );

        return;
      }

      if (
        !documentTypes.some(
          item => item.id === documentType
        )
      ) {

        showMessage(
          "uploadResult",
          "Please select a valid document type.",
          true
        );

        return;
      }

      const allowedExtensions =
        /\.(pdf|jpg|jpeg|png)$/i;

      if (!allowedExtensions.test(file.name)) {

        showMessage(
          "uploadResult",
          "Only PDF, JPG, JPEG and PNG files are supported by this form.",
          true
        );

        return;
      }

      if (file.size > 5 * 1024 * 1024) {

        showMessage(
          "uploadResult",
          "File size must not exceed 5 MB.",
          true
        );

        return;
      }

      const formData = new FormData();

      formData.append(
        "document",
        file
      );

      formData.append(
        "documentType",
        documentType
      );

      const button =
        event.currentTarget.querySelector(
          'button[type="submit"]'
        );

      setLoading(
        button,
        true,
        "Analyzing...",
        "Upload & Analyze"
      );

      setText(
        "uploadResult",
        "Uploading and extracting document evidence..."
      );

      try {

        const data = await request(
          "/api/upload",
          {
            method: "POST",
            body: formData
          }
        );

        await refreshDashboard();

        const name =
          data.document?.originalName ||
          data.originalName ||
          file.name;

        const typeName =
          documentTypes.find(
            item => item.id === documentType
          )?.name;

        showMessage(

          "uploadResult",

          `${name} uploaded successfully as ${typeName}.`
        );

        $("document").value = "";

      } catch (error) {

        showMessage(
          "uploadResult",
          error.message,
          true
        );

      } finally {

        setLoading(
          button,
          false,
          "",
          "Upload & Analyze"
        );
      }
    }
  );

  /* =========================================
     GST VS BANK COMPARISON
  ========================================= */

  $("compareFinancials")?.addEventListener(

    "click",

    async event => {

      event.preventDefault();

      const button = event.currentTarget;

      const container = $("comparisonResult");

      const gstFileId =
        $("gstDocumentSelect")?.value;

      const bankFileId =
        $("bankDocumentSelect")?.value;

      if (!gstFileId || !bankFileId) {

        setText(

          "comparisonResult",

          "Please upload and select both a GST Return Summary and a Bank Statement."
        );

        return;
      }

      if (gstFileId === bankFileId) {

        setText(
          "comparisonResult",
          "Please select two different documents."
        );

        return;
      }

      setLoading(
        button,
        true,
        "Comparing...",
        "Compare Financial Data"
      );

      setText(
        "comparisonResult",
        "Analyzing GST turnover and bank credits..."
      );

      try {

        const response = await postJSON(

          "/api/compare-financials",

          {
            gstFileId,
            bankFileId
          }
        );

        const result =
          response.comparison ||
          response.result ||
          response;

        if (!result.status) {

          throw new Error(
            "The server did not return a valid comparison result."
          );
        }

        /*
          Refresh dashboard statistics and readiness
          after the financial comparison.
        */

        try {

          await refreshDashboard();

        } catch (refreshError) {

          console.warn(
            "Comparison saved, dashboard refresh failed:",
            refreshError
          );
        }

        renderComparison(result);

      } catch (error) {

        if (container) {

          container.replaceChildren();

          const message =
            document.createElement("p");

          message.className =
            "error-message";

          message.textContent =
            "Comparison failed: " +
            error.message;

          container.appendChild(message);
        }

      } finally {

        setLoading(
          button,
          false,
          "",
          "Compare Financial Data"
        );
      }
    }
  );

  /* Clear outdated comparison display when
     the selected documents change. */

  [
    "gstDocumentSelect",
    "bankDocumentSelect"
  ].forEach(id => {

    $(id)?.addEventListener(
      "change",
      () => {

        setText(
          "comparisonResult",
          "Documents selected. Click Compare Financial Data to generate a new result."
        );
      }
    );
  });


/* =========================================
   ALL DOCUMENT COMPARISON
========================================= */

function renderAllComparison(result) {

  const container = $("allComparisonResult");
  const tbody = $("allComparisonBody");

  if (!container || !tbody) return;

  container.replaceChildren();
  tbody.replaceChildren();

  const heading = document.createElement("h3");

  heading.textContent =
    "Overall Document Consistency";

  container.appendChild(heading);

  container.appendChild(
    makeStatus(result.status)
  );

  const results = Array.isArray(result.results)
    ? result.results
    : [];

  const summary = document.createElement("p");

  summary.textContent =
    `${results.length} document checks completed.`;

  container.appendChild(summary);

  if (!results.length) {

    makeEmptyRow(
      tbody,
      4,
      "No comparison results available."
    );

    return;
  }

  results.forEach(item => {

    const row = document.createElement("tr");

    /* Check name */

    makeCell(
      row,
      item.check || "Document Check"
    );

    /* Status */

    const statusCell =
      document.createElement("td");

    statusCell.appendChild(
      makeStatus(item.status)
    );

    row.appendChild(statusCell);

    /* Reason and difference */

    let reason =
      item.reason || "Human review required.";

    if (item.differencePercent != null) {

      reason +=
        ` | Difference: ${item.differencePercent}%`;
    }

    makeCell(row, reason);

    /* Evidence */

    const evidence = Array.isArray(item.evidence)
      ? item.evidence.join(", ")
      : item.evidence || "Not available";

    makeCell(row, evidence);

    tbody.appendChild(row);
  });

  const disclaimer =
    document.createElement("p");

  disclaimer.className = "muted";

  disclaimer.textContent =
    "Human verification is required. No automated loan approval or eligibility decision.";

  container.appendChild(disclaimer);
}


/* =========================================
   COMPARE ALL DOCUMENTS BUTTON
========================================= */

$("compareAllDocuments")?.addEventListener(

  "click",

  async event => {

    event.preventDefault();

    const button = event.currentTarget;

    const payload = {

      gstFileId:
        $("gstDocumentSelect")?.value,

      bankFileId:
        $("bankDocumentSelect")?.value,

      itrFileId:
        $("itrDocumentSelect")?.value,

      udyamFileId:
        $("udyamDocumentSelect")?.value
    };

    const tbody = $("allComparisonBody");

    tbody?.replaceChildren();

    if (
      !payload.gstFileId ||
      !payload.bankFileId ||
      !payload.itrFileId ||
      !payload.udyamFileId
    ) {

      showMessage(
        "allComparisonMessage",
        "Please upload and select all four documents.",
        true
      );

      setText(
        "allComparisonResult",
        "All four documents are required."
      );

      makeEmptyRow(
        tbody,
        4,
        "Waiting for document selection."
      );

      return;
    }

    if (
      new Set(Object.values(payload)).size !== 4
    ) {

      showMessage(
        "allComparisonMessage",
        "Please select four different documents.",
        true
      );

      setText(
        "allComparisonResult",
        "Invalid document selection."
      );

      return;
    }

    setLoading(
      button,
      true,
      "Comparing Documents...",
      "Compare All Documents"
    );

    setText(
      "allComparisonMessage",
      ""
    );

    setText(
      "allComparisonResult",
      "Analyzing GST, Bank, ITR and Udyam documents..."
    );

    const selectIds = [
      "gstDocumentSelect",
      "bankDocumentSelect",
      "itrDocumentSelect",
      "udyamDocumentSelect"
    ];

    const previousStates = selectIds.map(id => ({
      element: $(id),
      disabled: $(id)?.disabled
    }));

    previousStates.forEach(item => {
      if (item.element) {
        item.element.disabled = true;
      }
    });

    try {

      const response = await postJSON(

        "/api/compare-all-documents",

        payload
      );

      const result =
        response.comparison ||
        response.result ||
        response;

      if (
        !result.status ||
        !Array.isArray(result.results)
      ) {

        throw new Error(
          "Invalid comparison response from server."
        );
      }

      renderAllComparison(result);

      showMessage(
        "allComparisonMessage",
        "All document checks completed successfully."
      );

    } catch (error) {

      showMessage(
        "allComparisonMessage",
        "Comparison failed: " + error.message,
        true
      );

      setText(
        "allComparisonResult",
        "Unable to complete document comparison."
      );

      makeEmptyRow(
        tbody,
        4,
        "Comparison failed. Please try again."
      );

    } finally {

      previousStates.forEach(item => {
        if (item.element) {
          item.element.disabled = item.disabled;
        }
      });

      setLoading(
        button,
        false,
        "",
        "Compare All Documents"
      );
    }
  }
);


/* =========================================
   RESET ALL COMPARISON ON DOCUMENT CHANGE
========================================= */

[
  "gstDocumentSelect",
  "bankDocumentSelect",
  "itrDocumentSelect",
  "udyamDocumentSelect"

].forEach(id => {

  $(id)?.addEventListener("change", () => {

    setText(
      "allComparisonMessage",
      ""
    );

    setText(
      "allComparisonResult",
      "Documents selected. Click Compare All Documents."
    );

    const tbody = $("allComparisonBody");

    if (tbody) {

      tbody.replaceChildren();

      makeEmptyRow(
        tbody,
        4,
        "Waiting for new comparison."
      );
    }
  });
});


  /* =========================================
     LOAN OFFICER REVIEW
  ========================================= */

  $("reviewForm")?.addEventListener(

    "submit",

    async event => {

      event.preventDefault();

      const payload = {

        officerName:
          $("officerName").value.trim(),

        fileId:
          $("reviewDocument").value,

        status:
          $("reviewStatus").value,

        comments:
          $("comments").value.trim()
      };

      if (!payload.officerName) {

        showMessage(
          "reviewResult",
          "Please enter the officer name.",
          true
        );

        return;
      }

      if (!payload.fileId) {

        showMessage(
          "reviewResult",
          "Please upload and select a document first.",
          true
        );

        return;
      }

      if (
        !["Verified", "Needs Correction"]
          .includes(payload.status)
      ) {

        showMessage(
          "reviewResult",
          "Please select a valid review status.",
          true
        );

        return;
      }

      if (
        payload.status === "Needs Correction" &&
        !payload.comments
      ) {

        showMessage(
          "reviewResult",
          "Please explain the required correction in the comments.",
          true
        );

        return;
      }

      const button =
        event.currentTarget.querySelector(
          'button[type="submit"]'
        );

      setLoading(
        button,
        true,
        "Saving Review...",
        "Save Officer Review"
      );

      try {

        await postJSON(
          "/api/review",
          payload
        );

        await refreshDashboard();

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

      } finally {

        setLoading(
          button,
          false,
          "",
          "Save Officer Review"
        );
      }
    }
  );

  /* =========================================
     INITIAL APPLICATION LOAD
  ========================================= */

  refreshDashboard(true).catch(error => {

    console.error(
      "Dashboard loading failed:",
      error
    );

    setText(
      "lenderName",
      "Unable to load lender information."
    );

    setText(
      "progressDescription",
      error.message
    );

    showMessage(
      "businessMessage",
      error.message,
      true
    );

    showMessage(
      "uploadResult",
      error.message,
      true
    );

    setText(
      "comparisonResult",
      error.message
    );
  });

});
