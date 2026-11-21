
require("dotenv").config();

const fs = require("fs");

const MODELS = {
  image: process.env.NEXUS_IMAGE_MODEL,
  audio: process.env.NEXUS_AUDIO_MODEL,
  text: process.env.NEXUS_TEXT_MODEL,
  speech: process.env.NEXUS_SPEECH_MODEL
};

function config(kind) {
  const base = process.env.NEXUS_API_BASE_URL;
  const key = process.env.NEXUS_API_KEY;
  const model = MODELS[kind];

  if (!base || !key || !model) {
    throw new Error(
      `Nexus ${kind} not configured. Set NEXUS_API_BASE_URL, NEXUS_API_KEY and NEXUS_${kind.toUpperCase()}_MODEL`
    );
  }

  if (!/^https:\/\//.test(base)) {
    throw new Error(
      "Nexus API base URL must use HTTPS"
    );
  }

  return {
    url: base.replace(/\/$/, "") + "/chat/completions",
    key,
    model
  };
}

async function chat(kind, messages) {
  const settings = config(kind);

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    45000
  );

  try {
    const response = await fetch(settings.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${settings.key}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: settings.model,
        messages,
        temperature: 0
      }),
      signal: controller.signal
    });

    const raw = await response.text();

    if (!response.ok) {
      throw new Error(
        `Nexus ${kind} request failed (${response.status}): ` +
        raw.slice(0, 250)
      );
    }

    const data = JSON.parse(raw);

    return data.choices?.[0]?.message?.content || "";
  } finally {
    clearTimeout(timeout);
  }
}

function jsonResult(text) {
  const cleaned = String(text)
    .replace(/^```(?:json)?\s*/, "")
    .replace(/```\s*$/, "")
    .trim();

  const result = JSON.parse(cleaned);

  if (
    !result ||
    typeof result !== "object" ||
    Array.isArray(result)
  ) {
    throw new Error("AI returned invalid JSON");
  }

  return result;
}

// IMAGE EXTRACTION
async function extractImage(
  filePath,
  mimeType,
  documentType
) {
  const base64 = fs.readFileSync(filePath)
    .toString("base64");

  const prompt = `
This is a synthetic ${documentType} financial document.

Extract only visibly supported values.

Return ONLY valid JSON with these keys:

{
  "annualTurnover": null,
  "annualBankCredits": null,
  "financialYear": null,
  "monthsCovered": null,
  "yearsCovered": null,
  "businessName": null,
  "notes": ""
}

Rules:
- Use numbers for financial amounts.
- Do not guess missing values.
- Use null when information is unavailable.
- Financial year format: 2025-2026.
- Do not predict loan approval.
`;

  const result = await chat("image", [
    {
      role: "user",
      content: [
        {
          type: "text",
          text: prompt
        },
        {
          type: "image_url",
          image_url: {
            url: `data:${mimeType};base64,${base64}`
          }
        }
      ]
    }
  ]);

  return jsonResult(result);
}

// AUDIO TRANSCRIPTION
async function transcribeAudio(
  filePath,
  mimeType
) {
  const base64 = fs.readFileSync(filePath)
    .toString("base64");

  const format = mimeType.includes("wav")
    ? "wav"
    : "mp3";

  const result = await chat("audio", [
    {
      role: "user",
      content: [
        {
          type: "text",
          text: `
Transcribe the spoken business description accurately.

The audio may be in English or Hindi.

Return ONLY valid JSON:
{"transcript": "..."}

Do not invent missing words.
`
        },
        {
          type: "input_audio",
          input_audio: {
            data: base64,
            format
          }
        }
      ]
    }
  ]);

  return jsonResult(result);
}

// HINDI GUIDANCE
async function translateHindi(text) {
  const result = await chat("text", [
    {
      role: "system",
      content: `
Translate document-readiness guidance into simple Hindi.

Rules:
- Do not predict loan approval.
- Do not state loan eligibility or rejection.
- Do not provide interest rates.
- Do not provide credit scores.
- Do not provide tax or legal advice.
- Explain missing documents clearly.
- Return only Hindi text.
`
    },
    {
      role: "user",
      content: text
    }
  ]);

  return String(result).trim();
}

module.exports = {
  extractImage,
  transcribeAudio,
  translateHindi
};
