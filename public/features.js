
document.addEventListener("DOMContentLoaded", () => {
  const $ = id => document.getElementById(id);

  const output = (id, text) => {
    $(id).textContent = text;
  };

  async function api(url, options) {
    const response = await fetch(url, options);
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Request failed");
    }

    return data;
  }

  async function uploadAudio(file) {
    const formData = new FormData();

    formData.append("audio", file, file.name);

    output("audioResult", "Transcribing audio...");

    try {
      const data = await api("/api/audio", {
        method: "POST",
        body: formData
      });

      output(
        "audioResult",
        data.description.transcript
      );
    } catch (error) {
      output(
        "audioResult",
        "Error: " + error.message
      );
    }
  }

  // AUDIO FILE UPLOAD
  $("audioForm").addEventListener(
    "submit",
    event => {
      event.preventDefault();

      const file = $("audioFile").files[0];

      if (file) {
        uploadAudio(file);
      }
    }
  );

  // MICROPHONE RECORDING
  let recorder;
  let chunks = [];
  let stream;

  $("startRecord").onclick = async () => {
    try {
      stream = await navigator.mediaDevices
        .getUserMedia({ audio: true });

      const mime = [
        "audio/webm",
        "audio/mp4"
      ].find(type =>
        MediaRecorder.isTypeSupported(type)
      );

      if (!mime) {
        stream.getTracks().forEach(
          track => track.stop()
        );

        throw new Error(
          "Recording format unsupported. Upload MP3/WAV instead."
        );
      }

      recorder = new MediaRecorder(stream, {
        mimeType: mime
      });

      chunks = [];

      recorder.ondataavailable = event => {
        chunks.push(event.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach(
          track => track.stop()
        );

        output(
          "audioResult",
          "Recording captured. Save and convert to MP3/WAV before transcription."
        );

        const blob = new Blob(chunks, {
          type: mime
        });

        const url = URL.createObjectURL(blob);

        const link = $("recordingDownload");

        link.href = url;

        link.download =
          mime === "audio/webm"
            ? "recording.webm"
            : "recording.m4a";

        link.hidden = false;
      };

      recorder.start();

      $("stopRecord").disabled = false;
      $("startRecord").disabled = true;

      output(
        "audioResult",
        "Recording in progress..."
      );
    } catch (error) {
      output(
        "audioResult",
        "Microphone error: " + error.message
      );
    }
  };

  $("stopRecord").onclick = () => {
    if (recorder?.state === "recording") {
      recorder.stop();
    }

    $("stopRecord").disabled = true;
    $("startRecord").disabled = false;
  };

  // LOAD LENDER CHECKLIST
  $("loadChecklist").onclick = async () => {
    try {
      const data = await api("/api/checklist");

      const requirements =
        data.requiredDocuments.map(item => {
          let text = "- " + item.name;

          if (item.requiredMonths) {
            text += ` (${item.requiredMonths} months)`;
          }

          if (item.requiredYears) {
            text += ` (${item.requiredYears} years)`;
          }

          return text;
        }).join("\n");

      output(
        "checklistResult",
        `${data.lender}\n${requirements}\n` +
        `Allowed turnover difference: ` +
        `${data.turnoverThreshold * 100}%`
      );
    } catch (error) {
      output(
        "checklistResult",
        error.message
      );
    }
  };

  // ENGLISH GUIDANCE
  $("englishGuidance").onclick = async () => {
    try {
      const data = await api("/api/guidance");

      output("guidanceText", data.text);

      $("guidanceText").lang = "en";
    } catch (error) {
      output(
        "guidanceText",
        error.message
      );
    }
  };

  // HINDI GUIDANCE
  $("hindiGuidance").onclick = async () => {
    output(
      "guidanceText",
      "Generating Hindi guidance through Nexus..."
    );

    try {
      const data = await api(
        "/api/guidance/hindi",
        { method: "POST" }
      );

      output("guidanceText", data.text);

      $("guidanceText").lang = "hi";
    } catch (error) {
      output(
        "guidanceText",
        "Error: " + error.message
      );
    }
  };

  // SAFE QUESTION ANSWERING
  $("askForm").onsubmit = async event => {
    event.preventDefault();

    try {
      const data = await api("/api/ask", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          question: $("ownerQuestion").value
        })
      });

      output("answerText", data.answer);
    } catch (error) {
      output(
        "answerText",
        error.message
      );
    }
  };

  // AUDIO OUTPUT STATUS
  $("speakGuidance").onclick = () => {
    output(
      "speechStatus",
      "Nexus-generated Hindi audio is not yet configured. A compatible Nexus speech model and endpoint are required."
    );
  };
});
