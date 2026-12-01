
document.addEventListener("DOMContentLoaded", () => {

  const $ = id => document.getElementById(id);

  let recorder = null;
  let stream = null;
  let chunks = [];
  let recordingURL = null;

  let isUploading = false;
  let isRecording = false;
  let isGeneratingGuidance = false;

  let currentGuidance = "";
  let guidanceLanguage = "en-IN";

  /* =========================================
     HELPER FUNCTIONS
  ========================================= */

  function output(id, text) {

    const element = $(id);

    if (element) {
      element.textContent = text ?? "";
    }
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

  function stopMicrophone() {

    if (stream) {

      stream.getTracks().forEach(track => {
        track.stop();
      });

      stream = null;
    }
  }

  function updateRecordingButtons(recording) {

    isRecording = recording;

    if ($("startRecord")) {
      $("startRecord").disabled = recording;
    }

    if ($("stopRecord")) {
      $("stopRecord").disabled = !recording;
    }
  }

  /* =========================================
     API REQUEST HANDLER
  ========================================= */

  async function api(url, options = {}) {

    let response;

    try {

      response = await fetch(url, {
        cache: "no-store",
        ...options
      });

    } catch {

      throw new Error(
        "Cannot connect to the server. Make sure Node.js is running."
      );
    }

    let data;

    try {

      data = await response.json();

    } catch {

      throw new Error(
        `Invalid server response (${response.status}). Check the backend API route.`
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

  function postJSON(url, body = {}) {

    return api(url, {

      method: "POST",

      headers: {
        "Content-Type": "application/json"
      },

      body: JSON.stringify(body)
    });
  }

  /* =========================================
     AUDIO FILE VALIDATION
  ========================================= */

  function validateAudio(file) {

    if (!file) {

      throw new Error(
        "Please select an audio file."
      );
    }

    const allowedExtensions =
      /\.(mp3|wav)$/i;

    if (!allowedExtensions.test(file.name)) {

      throw new Error(
        "Please upload an MP3 or WAV audio file."
      );
    }

    if (file.size === 0) {

      throw new Error(
        "The selected audio file is empty."
      );
    }

    const maxSize = 5 * 1024 * 1024;

    if (file.size > maxSize) {

      throw new Error(
        "Audio file size must not exceed 5 MB."
      );
    }
  }

  /* =========================================
     AUDIO UPLOAD AND TRANSCRIPTION
  ========================================= */

  async function uploadAudio(file) {

    if (isUploading) return;

    const button =
      $("audioForm")?.querySelector(
        'button[type="submit"]'
      );

    try {

      validateAudio(file);

      isUploading = true;

      setLoading(
        button,
        true,
        "Transcribing...",
        "Upload & Transcribe"
      );

      output(
        "audioResult",
        "Uploading audio and generating transcription..."
      );

      const formData = new FormData();

      formData.append(
        "audio",
        file,
        file.name
      );

      const data = await api(
        "/api/audio",
        {
          method: "POST",
          body: formData
        }
      );

      const transcript =

        data.description?.transcript ||

        data.transcript ||

        data.text ||

        (
          typeof data.description === "string"
            ? data.description
            : ""
        );

      if (
        typeof transcript !== "string" ||
        !transcript.trim()
      ) {

        throw new Error(
          "The transcription service did not return readable text."
        );
      }

      output(
        "audioResult",
        "Audio transcription completed.\n\n" +
        transcript
      );

      if ($("audioFile")) {
        $("audioFile").value = "";
      }

    } catch (error) {

      output(
        "audioResult",
        "Error: " + error.message
      );

    } finally {

      isUploading = false;

      setLoading(
        button,
        false,
        "",
        "Upload & Transcribe"
      );
    }
  }

  $("audioForm")?.addEventListener(
    "submit",
    async event => {

      event.preventDefault();

      const file =
        $("audioFile")?.files[0];

      await uploadAudio(file);
    }
  );

  /* =========================================
     RECORDING PREVIEW
  ========================================= */

  function createAudioPreview(url) {

    let player = $("recordingPreview");

    if (!player) {

      player =
        document.createElement("audio");

      player.id = "recordingPreview";

      player.controls = true;

      player.preload = "metadata";

      const result = $("audioResult");

      if (result) {
        result.insertAdjacentElement(
          "afterend",
          player
        );
      }
    }

    player.src = url;

    player.hidden = false;
  }

  /* =========================================
     MICROPHONE RECORDING
  ========================================= */

  $("startRecord")?.addEventListener(
    "click",
    async () => {

      if (isRecording) return;

      try {

        if (
          !navigator.mediaDevices ||
          !navigator.mediaDevices.getUserMedia
        ) {

          throw new Error(
            "Microphone access requires localhost or a secure HTTPS connection."
          );
        }

        if (
          typeof MediaRecorder === "undefined"
        ) {

          throw new Error(
            "Your browser does not support audio recording."
          );
        }

        if ($("startRecord")) {
          $("startRecord").disabled = true;
        }

        output(
          "audioResult",
          "Requesting microphone permission..."
        );

        stream =
          await navigator.mediaDevices.getUserMedia({
            audio: true
          });

        const supportedFormats = [

          "audio/webm;codecs=opus",

          "audio/webm",

          "audio/mp4",

          "audio/ogg;codecs=opus"

        ];

        const mimeType =
          supportedFormats.find(type =>
            MediaRecorder.isTypeSupported(type)
          );

        recorder = mimeType

          ? new MediaRecorder(stream, {
              mimeType
            })

          : new MediaRecorder(stream);

        chunks = [];

        if (recordingURL) {

          URL.revokeObjectURL(recordingURL);

          recordingURL = null;
        }

        if ($("recordingDownload")) {

          $("recordingDownload").hidden = true;

          $("recordingDownload")
            .removeAttribute("href");
        }

        if ($("recordingPreview")) {

          $("recordingPreview").pause();

          $("recordingPreview")
            .removeAttribute("src");

          $("recordingPreview").load();

          $("recordingPreview").hidden = true;
        }

        recorder.ondataavailable = event => {

          if (event.data.size > 0) {
            chunks.push(event.data);
          }
        };

        recorder.onerror = event => {

          output(
            "audioResult",
            "Recording failed: " +
            (
              event.error?.message ||
              "Unknown recording error"
            )
          );

          stopMicrophone();

          updateRecordingButtons(false);
        };

        recorder.onstop = () => {

          try {

            const actualMime =
              recorder.mimeType ||
              chunks[0]?.type ||
              "audio/webm";

            const blob = new Blob(
              chunks,
              {
                type: actualMime
              }
            );

            if (!blob.size) {

              throw new Error(
                "No audio was recorded. Please try again."
              );
            }

            let extension = "webm";

            if (actualMime.includes("mp4")) {

              extension = "m4a";

            } else if (
              actualMime.includes("ogg")
            ) {

              extension = "ogg";

            } else if (
              actualMime.includes("wav")
            ) {

              extension = "wav";
            }

            recordingURL =
              URL.createObjectURL(blob);

            const link =
              $("recordingDownload");

            if (link) {

              link.href = recordingURL;

              link.download =
                `creditexplain-recording-${Date.now()}.${extension}`;

              link.hidden = false;

              link.textContent =
                "Download Recording";
            }

            createAudioPreview(recordingURL);

            output(
              "audioResult",

              "Recording completed successfully.\n\n" +

              "You can listen to the recording or download it.\n\n" +

              (
                extension === "wav"

                  ? "Upload the saved WAV file for transcription."

                  : "Convert the downloaded recording to MP3 or WAV before uploading it for transcription."
              )
            );

          } catch (error) {

            output(
              "audioResult",
              "Recording error: " +
              error.message
            );

          } finally {

            stopMicrophone();

            updateRecordingButtons(false);
          }
        };

        recorder.start();

        updateRecordingButtons(true);

        output(
          "audioResult",
          "Recording in progress...\nSpeak your synthetic business description."
        );

      } catch (error) {

        stopMicrophone();

        updateRecordingButtons(false);

        let message = error.message;

        if (
          error.name === "NotAllowedError"
        ) {

          message =
            "Microphone permission denied. Allow microphone access in your browser.";
        }

        if (
          error.name === "NotFoundError"
        ) {

          message =
            "No microphone was detected.";
        }

        output(
          "audioResult",
          "Microphone error: " + message
        );
      }
    }
  );

  /* =========================================
     STOP RECORDING
  ========================================= */

  $("stopRecord")?.addEventListener(
    "click",
    () => {

      if (
        recorder &&
        recorder.state !== "inactive"
      ) {

        if ($("stopRecord")) {
          $("stopRecord").disabled = true;
        }

        output(
          "audioResult",
          "Processing recorded audio..."
        );

        recorder.stop();

      } else {

        stopMicrophone();

        updateRecordingButtons(false);
      }
    }
  );

  updateRecordingButtons(false);

  /* =========================================
     CONFIGURABLE LENDER CHECKLIST
  ========================================= */

  $("loadChecklist")?.addEventListener(
    "click",
    async event => {

      const button = event.currentTarget;

      setLoading(
        button,
        true,
        "Loading...",
        "Load Checklist"
      );

      output(
        "checklistResult",
        "Loading lender requirements..."
      );

      try {

        const response =
          await api("/api/checklist");

        const data =
          response.checklist || response;

        if (
          !Array.isArray(data.requiredDocuments)
        ) {

          throw new Error(
            "Invalid lender checklist configuration."
          );
        }

        const requirements =
          data.requiredDocuments.map(
            (item, index) => {

              let text =
                `${index + 1}. ${item.name}`;

              if (item.requiredMonths != null) {

                text +=
                  ` - ${item.requiredMonths} months required`;
              }

              if (item.requiredYears != null) {

                text +=
                  ` - ${item.requiredYears} years required`;
              }

              return text;
            }
          ).join("\n");

        const threshold =
          data.turnoverThreshold;

        const thresholdText =

          typeof threshold === "number"

            ? `${Number((threshold * 100).toFixed(2))}%`

            : "Not configured";

        output(
          "checklistResult",

          "LENDER CHECKLIST\n\n" +

          `Lender: ${data.lender || "Demo Lender"}\n\n` +

          "Required Documents:\n" +

          requirements +

          "\n\nFinancial Consistency Threshold: " +

          thresholdText +

          "\n\nSource: Server-side JSON configuration."
        );

      } catch (error) {

        output(
          "checklistResult",
          "Error: " + error.message
        );

      } finally {

        setLoading(
          button,
          false,
          "",
          "Load Checklist"
        );
      }
    }
  );

  /* =========================================
     GUIDANCE HELPERS
  ========================================= */

  function stopSpeech() {

    if ("speechSynthesis" in window) {

      window.speechSynthesis.cancel();
    }
  }

  function clearGuidance() {

    stopSpeech();

    currentGuidance = "";

    output("speechStatus", "");
  }

  function saveGuidance(text, language) {

    if (
      typeof text !== "string" ||
      !text.trim()
    ) {

      throw new Error(
        "The server did not return valid guidance."
      );
    }

    currentGuidance = text.trim();

    guidanceLanguage = language;

    output(
      "guidanceText",
      currentGuidance
    );

    if ($("guidanceText")) {

      $("guidanceText").lang =
        language;
    }
  }

  function disableGuidanceButtons(disabled) {

    [
      "englishGuidance",
      "hindiGuidance"
    ].forEach(id => {

      if ($(id)) {
        $(id).disabled = disabled;
      }
    });
  }

  /* =========================================
     ENGLISH GUIDANCE
  ========================================= */

  $("englishGuidance")?.addEventListener(
    "click",
    async event => {

      if (isGeneratingGuidance) return;

      const button = event.currentTarget;

      isGeneratingGuidance = true;

      clearGuidance();

      disableGuidanceButtons(true);

      setLoading(
        button,
        true,
        "Generating...",
        "English Next Steps"
      );

      output(
        "guidanceText",
        "Generating document-readiness guidance..."
      );

      try {

        const data =
          await api("/api/guidance");

        saveGuidance(

          data.text ||
          data.guidance,

          "en-IN"
        );

      } catch (error) {

        output(
          "guidanceText",
          "Error: " + error.message
        );

      } finally {

        isGeneratingGuidance = false;

        disableGuidanceButtons(false);

        setLoading(
          button,
          false,
          "",
          "English Next Steps"
        );
      }
    }
  );

  /* =========================================
     HINDI GUIDANCE
  ========================================= */

  $("hindiGuidance")?.addEventListener(
    "click",
    async event => {

      if (isGeneratingGuidance) return;

      const button = event.currentTarget;

      isGeneratingGuidance = true;

      clearGuidance();

      disableGuidanceButtons(true);

      setLoading(
        button,
        true,
        "Generating Hindi...",
        "Hindi Next Steps"
      );

      output(
        "guidanceText",
        "Generating Hindi document-readiness guidance..."
      );

      try {

        const data = await api(

          "/api/guidance/hindi",

          {
            method: "POST"
          }
        );

        saveGuidance(

          data.text ||
          data.guidance,

          "hi-IN"
        );

        output(
          "speechStatus",
          "Hindi guidance is ready. Click Listen in Hindi to hear it."
        );

      } catch (error) {

        output(
          "guidanceText",
          "Hindi guidance error: " +
          error.message
        );

      } finally {

        isGeneratingGuidance = false;

        disableGuidanceButtons(false);

        setLoading(
          button,
          false,
          "",
          "Hindi Next Steps"
        );
      }
    }
  );

  /* =========================================
     BROWSER TEXT-TO-SPEECH
  ========================================= */

  let availableVoices = [];

  function loadVoices() {

    if ("speechSynthesis" in window) {

      availableVoices =
        window.speechSynthesis.getVoices();
    }
  }

  if ("speechSynthesis" in window) {

    loadVoices();

    window.speechSynthesis.addEventListener(
      "voiceschanged",
      loadVoices
    );
  }

  if ($("speakGuidance")) {

    $("speakGuidance").textContent =
      "Listen in Hindi";
  }

  /* =========================================
     HINDI AUDIO GUIDANCE
  ========================================= */

  $("speakGuidance")?.addEventListener(
    "click",
    () => {

      if (
        !("speechSynthesis" in window) ||
        typeof SpeechSynthesisUtterance === "undefined"
      ) {

        output(
          "speechStatus",
          "Text-to-speech is not supported by your browser."
        );

        return;
      }

      if (isGeneratingGuidance) {

        output(
          "speechStatus",
          "Please wait for guidance generation to finish."
        );

        return;
      }

      if (!currentGuidance.trim()) {

        output(
          "speechStatus",
          "Generate Hindi Next Steps first."
        );

        return;
      }

      if (guidanceLanguage !== "hi-IN") {

        output(
          "speechStatus",
          "Please generate Hindi guidance before using Hindi audio."
        );

        return;
      }

      stopSpeech();

      loadVoices();

      const hindiVoice =
        availableVoices.find(
          voice => voice.lang.toLowerCase() === "hi-in"
        ) ||

        availableVoices.find(
          voice => voice.lang.toLowerCase().startsWith("hi")
        );

      if (!hindiVoice) {

        output(
          "speechStatus",
          "No Hindi voice is available. Install or enable a Hindi text-to-speech voice in your browser or operating system."
        );

        return;
      }

      const speech =
        new SpeechSynthesisUtterance(
          currentGuidance
        );

      speech.lang = "hi-IN";

      speech.voice = hindiVoice;

      speech.rate = 0.9;

      speech.pitch = 1;

      speech.volume = 1;

      speech.onstart = () => {

        output(
          "speechStatus",
          "Playing Hindi audio guidance..."
        );
      };

      speech.onend = () => {

        output(
          "speechStatus",
          "Hindi audio playback completed."
        );
      };

      speech.onerror = event => {

        if (
          event.error === "canceled" ||
          event.error === "interrupted"
        ) {

          return;
        }

        output(
          "speechStatus",
          "Audio playback failed: " +
          event.error
        );
      };

      window.speechSynthesis.speak(speech);
    }
  );

  /* =========================================
     STOP AUDIO BUTTON
  ========================================= */

  const speakButton =
    $("speakGuidance");

  if (
    speakButton &&
    !$("stopGuidance")
  ) {

    const stopButton =
      document.createElement("button");

    stopButton.id = "stopGuidance";

    stopButton.type = "button";

    stopButton.className = "btn";

    stopButton.textContent =
      "Stop Audio";

    speakButton.insertAdjacentElement(
      "afterend",
      stopButton
    );
  }

  $("stopGuidance")?.addEventListener(
    "click",
    () => {

      stopSpeech();

      output(
        "speechStatus",
        "Audio playback stopped."
      );
    }
  );

  /* =========================================
     SAFE QUESTION ANSWERING
  ========================================= */

  $("askForm")?.addEventListener(
    "submit",
    async event => {

      event.preventDefault();

      const question =
        $("ownerQuestion")?.value.trim();

      const button =
        event.currentTarget.querySelector(
          'button[type="submit"]'
        );

      if (!question) {

        output(
          "answerText",
          "Please enter a question."
        );

        return;
      }

      if (question.length > 1000) {

        output(
          "answerText",
          "Please keep your question within 1000 characters."
        );

        return;
      }

      setLoading(
        button,
        true,
        "Processing...",
        "Get Safe Guidance"
      );

      output(
        "answerText",
        "Analyzing your documentation-readiness question..."
      );

      try {

        const data = await postJSON(
          "/api/ask",
          {
            question
          }
        );

        const answer =
          data.answer ||
          data.text;

        if (
          typeof answer !== "string" ||
          !answer.trim()
        ) {

          throw new Error(
            "The assistant did not return a valid answer."
          );
        }

        output(
          "answerText",

          answer +

          "\n\nNote: This assistant provides documentation-readiness guidance only. Final loan decisions require an authorized lender and human review."
        );

      } catch (error) {

        output(
          "answerText",
          "Error: " + error.message
        );

      } finally {

        setLoading(
          button,
          false,
          "",
          "Get Safe Guidance"
        );
      }
    }
  );

  /* =========================================
     STOP RECORDING AND SPEECH WHEN LEAVING
     AUDIO & AI WORKSPACE
  ========================================= */

  function handleWorkspaceChange() {

    const page =
      window.location.hash;

    if (page !== "#multimodal") {

      stopSpeech();

      if (
        recorder &&
        recorder.state !== "inactive"
      ) {

        recorder.stop();
      }
    }
  }

  document.addEventListener(
    "click",
    event => {

      const link =
        event.target.closest(".nav-link");

      if (!link) return;

      const target =
        link.getAttribute("href");

      if (target !== "#multimodal") {

        stopSpeech();

        if (
          recorder &&
          recorder.state !== "inactive"
        ) {

          recorder.stop();
        }
      }
    }
  );

  window.addEventListener(
    "hashchange",
    handleWorkspaceChange
  );

  window.addEventListener(
    "popstate",
    handleWorkspaceChange
  );

  /* =========================================
     CLEANUP
  ========================================= */

  window.addEventListener(
    "beforeunload",
    () => {

      stopSpeech();

      stopMicrophone();

      if (recordingURL) {

        URL.revokeObjectURL(
          recordingURL
        );
      }
    }
  );

});
