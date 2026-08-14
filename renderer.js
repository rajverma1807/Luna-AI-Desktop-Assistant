const { marked } = require("marked");
const { ipcRenderer } = require("electron");

const HISTORY_KEY = "lunaChatHistory";
const ACTIVE_CHAT_KEY = "lunaActiveChat";
const FILES_KEY = "lunaUploadedFiles";

let memory = JSON.parse(localStorage.getItem("lunaMemory") || "{}");
let activeChatId = localStorage.getItem(ACTIVE_CHAT_KEY) || null;
let uploadedFiles = JSON.parse(localStorage.getItem(FILES_KEY) || "[]");
let isGenerating = false;
let currentGenerationId = 0;

function escapeHtml(value = "") {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function getHistory() {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
}

function saveHistory(history) {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
}

function createChatRecord(title = "New Chat") {
    return {
        id: `chat-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        title,
        messages: [],
        updatedAt: Date.now()
    };
}

function ensureStarterChat() {
    const history = getHistory();
    if (!history.length) {
        const starter = createChatRecord("New Chat 1");
        starter.messages = [
            {
                role: "assistant",
                content: `Hello ${localStorage.getItem("userName") || "User"} 👋\n\nHow can I help you today?`
            }
        ];
        saveHistory([starter]);
        activeChatId = starter.id;
        localStorage.setItem(ACTIVE_CHAT_KEY, starter.id);
    }
}

function renderChatHistory() {
    const list = document.getElementById("chatHistoryList");
    const query = (document.getElementById("historySearch")?.value || "").toLowerCase().trim();
    const history = getHistory().filter((chat) => {
        if (!query) return true;
        return chat.title.toLowerCase().includes(query);
    });

    if (!list) return;

    list.innerHTML = history.length
        ? history.map((chat) => `
            <div class="history-item ${chat.id === activeChatId ? "active" : ""}">
                <button class="history-item-main" data-open-chat="${chat.id}">${escapeHtml(chat.title)}</button>
                <div class="history-actions">
                    <button class="history-btn" data-rename-chat="${chat.id}" title="Rename">✎</button>
                    <button class="history-btn danger" data-delete-chat="${chat.id}" title="Delete">🗑</button>
                </div>
            </div>
        `).join("")
        : '<div class="history-empty">No chats yet</div>';

    list.querySelectorAll("[data-open-chat]").forEach((button) => {
        button.addEventListener("click", () => loadChat(button.dataset.openChat));
    });
    list.querySelectorAll("[data-rename-chat]").forEach((button) => {
        button.addEventListener("click", () => renameChat(button.dataset.renameChat));
    });
    list.querySelectorAll("[data-delete-chat]").forEach((button) => {
        button.addEventListener("click", () => deleteChat(button.dataset.deleteChat));
    });
}

function getActiveChat() {
    const history = getHistory();
    const chat = history.find((item) => item.id === activeChatId) || history[0] || null;
    if (chat) {
        activeChatId = chat.id;
        localStorage.setItem(ACTIVE_CHAT_KEY, chat.id);
    }
    return chat;
}

function upsertChat(chat) {
    const history = getHistory();
    const index = history.findIndex((item) => item.id === chat.id);
    if (index >= 0) {
        history[index] = chat;
    } else {
        history.unshift(chat);
    }
    saveHistory(history);
    renderChatHistory();
}

function renderMessages(messages = []) {
    const box = document.getElementById("messages");
    if (!box) return;

    if (!messages.length) {
        box.innerHTML = `
            <div class="message ai">
                <div class="message-header"><b>🌙 ${escapeHtml(localStorage.getItem("assistantName") || "Luna")}</b></div>
                <div class="message-body">Hello 👋<br /><br />How can I help you today?</div>
            </div>
        `;
        return;
    }

    box.innerHTML = messages.map((message) => {
        if (message.role === "assistant") {
            const markdown = marked.parse(message.content || "", { breaks: true });
            return `
                <div class="message ai">
                    <div class="message-header"><b>🌙 ${escapeHtml(localStorage.getItem("assistantName") || "Luna")}</b></div>
                    <div class="message-body">${markdown}</div>
                    <div class="message-toolbar">
                        <button class="mini-btn" data-copy-code="true">Copy</button>
                        <button class="mini-btn" data-regenerate="true">Regenerate</button>
                    </div>
                </div>
            `;
        }

        return `
            <div class="message user">
                <div class="message-body">${escapeHtml(message.content || "")}</div>
            </div>
        `;
    }).join("");

    attachCopyButtonHandlers();
    box.scrollTop = box.scrollHeight;
}

function getMessagesFromDOM() {
    const box = document.getElementById("messages");
    if (!box) return [];
    return Array.from(box.querySelectorAll(".message")).map((item) => {
        const role = item.classList.contains("user") ? "user" : "assistant";
        const body = item.querySelector(".message-body")?.innerText?.trim() || item.innerText.trim();
        return { role, content: body };
    }).filter((item) => item.content);
}

function persistCurrentChat() {
    const history = getHistory();
    const currentMessages = getMessagesFromDOM();
    const active = getActiveChat();
    if (!active) return;
    active.messages = currentMessages;
    active.updatedAt = Date.now();
    if (active.title.startsWith("New Chat") && currentMessages[0]?.role === "user") {
        active.title = currentMessages[0].content.slice(0, 24) || active.title;
    }
    upsertChat(active);
    ipcRenderer.invoke("save-chat", JSON.stringify(active));
}

function renameChat(chatId) {
    const history = getHistory();
    const chat = history.find((item) => item.id === chatId);
    if (!chat) return;
    const next = prompt("Rename chat", chat.title);
    if (!next) return;
    chat.title = next.trim() || "Untitled Chat";
    saveHistory(history);
    renderChatHistory();
}

function deleteChat(chatId) {
    const history = getHistory();
    const next = history.filter((item) => item.id !== chatId);
    saveHistory(next);

    if (activeChatId === chatId) {
        activeChatId = next[0]?.id || null;
        localStorage.setItem(ACTIVE_CHAT_KEY, activeChatId || "");
        if (!next.length) {
            newChat(true);
            return;
        }
    }

    renderChatHistory();
    if (activeChatId) {
        loadChat(activeChatId);
    }
}

function loadChat(chatId) {
    const history = getHistory();
    const chat = history.find((item) => item.id === chatId);
    if (!chat) return;
    activeChatId = chat.id;
    localStorage.setItem(ACTIVE_CHAT_KEY, chat.id);
    renderMessages(chat.messages || []);
    renderChatHistory();
}

function newChat(skipReset = false) {
    const chat = createChatRecord(`New Chat ${getHistory().length + 1}`);
    chat.messages = [
        {
            role: "assistant",
            content: `Hello ${localStorage.getItem("userName") || "User"} 👋\n\nHow can I help you today?`
        }
    ];
    activeChatId = chat.id;
    localStorage.setItem(ACTIVE_CHAT_KEY, chat.id);
    upsertChat(chat);
    renderMessages(chat.messages);
    if (!skipReset) {
        document.getElementById("msg").value = "";
    }
}

function updateAutoGrow() {
    const input = document.getElementById("msg");
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
}

function showTypingIndicator() {
    const box = document.getElementById("messages");
    const indicator = document.createElement("div");
    indicator.className = "message ai typing-message";
    indicator.innerHTML = `
        <div class="message-header"><b>🌙 ${escapeHtml(localStorage.getItem("assistantName") || "Luna")}</b></div>
        <div class="message-body">
            <div class="typing">
                <span></span><span></span><span></span>
            </div>
        </div>
    `;
    box.appendChild(indicator);
    box.scrollTop = box.scrollHeight;
    return indicator;
}

function streamResponse(text, targetNode) {
    const body = targetNode.querySelector(".message-body");
    if (!body) return;
    body.innerHTML = "";
    let index = 0;
    const characters = text.split("");
    const printNext = () => {
        if (index >= characters.length) {
            body.innerHTML = marked.parse(text, { breaks: true });
            attachCopyButtonHandlers();
            return;
        }
        body.innerHTML += escapeHtml(characters[index]);
        index += 1;
        requestAnimationFrame(printNext);
    };
    printNext();
}

function speak(reply) {
    if (!("speechSynthesis" in window)) return;
    const utterance = new SpeechSynthesisUtterance(reply);
    utterance.lang = "en-US";
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.volume = 1;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
}

function attachCopyButtonHandlers() {
    document.querySelectorAll("[data-copy-code='true']").forEach((button) => {
        button.addEventListener("click", async () => {
            const closestMessage = button.closest(".message");
            const code = closestMessage?.querySelector("code")?.innerText || "";
            if (!code) return;
            await navigator.clipboard.writeText(code);
            button.textContent = "Copied";
            setTimeout(() => (button.textContent = "Copy"), 1200);
        });
    });

    document.querySelectorAll("[data-regenerate='true']").forEach((button) => {
        button.addEventListener("click", () => {
            const prompt = getMessagesFromDOM().find((item) => item.role === "user")?.content;
            if (prompt) {
                const input = document.getElementById("msg");
                input.value = prompt;
                sendMessage();
            }
        });
    });
}

function handleFileSelection(files) {
    uploadedFiles = Array.from(files).map((file) => ({
        id: `file-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        name: file.name,
        size: file.size,
        type: file.type || "application/octet-stream",
        preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : ""
    }));
    localStorage.setItem(FILES_KEY, JSON.stringify(uploadedFiles));
    renderUploadPreview();
}

function renderUploadPreview() {
    const preview = document.getElementById("uploadPreview");
    if (!preview) return;

    if (!uploadedFiles.length) {
        preview.innerHTML = `
            <div class="upload-placeholder">
                <span>📎</span>
                <span>Drop files here</span>
            </div>
        `;
        return;
    }

    preview.innerHTML = uploadedFiles.map((file) => `
        <div class="upload-chip">
            ${file.preview ? `<img src="${file.preview}" alt="${escapeHtml(file.name)}" class="upload-image" />` : `<span class="upload-file-icon">📄</span>`}
            <span class="upload-file-name">${escapeHtml(file.name)}</span>
            <button class="upload-remove" data-remove-file="${file.id}">×</button>
        </div>
    `).join("");

    preview.querySelectorAll("[data-remove-file]").forEach((button) => {
        button.addEventListener("click", () => removeUploadedFile(button.dataset.removeFile));
    });
}

function removeUploadedFile(fileId) {
    uploadedFiles = uploadedFiles.filter((file) => file.id !== fileId);
    localStorage.setItem(FILES_KEY, JSON.stringify(uploadedFiles));
    renderUploadPreview();
}

function toggleSidebar(force = null) {
    const sidebar = document.getElementById("sidebar");
    if (!sidebar) return;

    if (window.innerWidth <= 720) {
        const shouldOpen = force ?? !sidebar.classList.contains("open");
        sidebar.classList.toggle("open", shouldOpen);
        return;
    }

    const shouldCollapse = force ?? !sidebar.classList.contains("collapsed");
    sidebar.classList.toggle("collapsed", shouldCollapse);
}

async function sendMessage() {
    const input = document.getElementById("msg");
    const text = input.value.trim();
    if (!text || isGenerating) return;

    const chat = getActiveChat() || createChatRecord("New Chat 1");
    const userMessage = { role: "user", content: text };
    const assistantMessage = { role: "assistant", content: "" };
    chat.messages.push(userMessage, assistantMessage);
    activeChatId = chat.id;
    localStorage.setItem(ACTIVE_CHAT_KEY, chat.id);
    upsertChat(chat);
    renderMessages(chat.messages);

    input.value = "";
    updateAutoGrow();

    const lower = text.toLowerCase();
    const specialReply = [
        ["remember ", "remember"],
        ["what do you remember", "memory"],
        ["forget everything", "memory-clear"],
        ["open calculator", "tool"],
        ["open notepad", "tool"],
        ["open chrome", "tool"],
        ["open google", "tool"],
        ["open youtube", "tool"],
        ["open github", "tool"],
        ["find ", "find"],
        ["create folder ", "folder"],
        ["delete folder ", "folder"],
        ["take screenshot", "tool"],
        ["screenshot", "tool"],
        ["system info", "tool"],
        ["pc info", "tool"],
        ["computer info", "tool"],
        ["summarize pdf", "pdf"],
        ["pdf summary", "pdf"]
    ];

    for (const [trigger, type] of specialReply) {
        if (lower.startsWith(trigger) || lower.includes(trigger)) {
            if (type === "remember") {
                memory.last = text.substring(9);
                saveMemory();
                chat.messages[chat.messages.length - 1] = { role: "assistant", content: "✅ I'll remember that." };
                upsertChat(chat);
                renderMessages(chat.messages);
                return;
            }

            if (type === "memory") {
                const reply = Object.keys(memory).length ? JSON.stringify(memory, null, 2) : "I don't remember anything yet.";
                chat.messages[chat.messages.length - 1] = { role: "assistant", content: reply };
                upsertChat(chat);
                renderMessages(chat.messages);
                return;
            }

            if (type === "memory-clear") {
                memory = {};
                saveMemory();
                chat.messages[chat.messages.length - 1] = { role: "assistant", content: "🗑 Memory Cleared." };
                upsertChat(chat);
                renderMessages(chat.messages);
                return;
            }

            if (type === "tool") {
                if (lower.includes("open calculator") && confirm("Allow Luna to open Calculator?")) ipcRenderer.send("open-calculator");
                if (lower.includes("open notepad") && confirm("Allow Luna to open Notepad?")) ipcRenderer.send("open-notepad");
                if (lower.includes("open chrome") && confirm("Allow Luna to open Chrome?")) ipcRenderer.send("open-chrome");
                if (lower.includes("open google") && confirm("Open Google?")) ipcRenderer.send("open-website", "https://www.google.com");
                if (lower.includes("open youtube") && confirm("Open YouTube?")) ipcRenderer.send("open-website", "https://www.youtube.com");
                if (lower.includes("open github") && confirm("Open GitHub?")) ipcRenderer.send("open-website", "https://github.com");
                if (lower.includes("take screenshot") || lower === "screenshot") {
                    const reply = await ipcRenderer.invoke("take-screenshot");
                    chat.messages[chat.messages.length - 1] = { role: "assistant", content: `📸 ${reply}` };
                    upsertChat(chat);
                    renderMessages(chat.messages);
                    return;
                }
                if (lower === "system info" || lower === "pc info" || lower === "computer info") {
                    const info = await ipcRenderer.invoke("system-info");
                    chat.messages[chat.messages.length - 1] = { role: "assistant", content: `💻 System Information\n\n${info}` };
                    upsertChat(chat);
                    renderMessages(chat.messages);
                    return;
                }
                chat.messages[chat.messages.length - 1] = { role: "assistant", content: `⚙️ Executing: ${text}` };
                upsertChat(chat);
                renderMessages(chat.messages);
                return;
            }

            if (type === "find") {
                const fileName = text.substring(5);
                ipcRenderer.send("find-file", fileName);
                chat.messages[chat.messages.length - 1] = { role: "assistant", content: `🔍 Searching...\n\n<b>${fileName}</b>` };
                upsertChat(chat);
                renderMessages(chat.messages);
                return;
            }

            if (type === "folder") {
                const folderName = text.substring(14).trim();
                const reply = await ipcRenderer.invoke(lower.startsWith("create folder ") ? "create-folder" : "delete-folder", folderName);
                chat.messages[chat.messages.length - 1] = { role: "assistant", content: reply };
                upsertChat(chat);
                renderMessages(chat.messages);
                return;
            }

            if (type === "pdf") {
                summarizePDF();
                return;
            }
        }
    }

    isGenerating = true;
    const indicator = showTypingIndicator();
    const token = ++currentGenerationId;

    try {
        const reply = await ipcRenderer.invoke("ask-ai", text);
        if (token !== currentGenerationId) return;
        chat.messages[chat.messages.length - 1] = { role: "assistant", content: reply };
        const title = chat.title.startsWith("New Chat") ? text.slice(0, 24) : chat.title;
        chat.title = title || "New Chat";
        upsertChat(chat);
        indicator.remove();
        renderMessages(chat.messages);
        streamResponse(reply, document.querySelector(".message.ai:last-child"));
        speak(reply);
    } catch (err) {
        chat.messages[chat.messages.length - 1] = { role: "assistant", content: `⚠️ ${err.message}` };
        upsertChat(chat);
        indicator.remove();
        renderMessages(chat.messages);
    } finally {
        isGenerating = false;
    }
}

async function summarizePDF() {
    const chat = getActiveChat() || createChatRecord("New Chat 1");
    const message = { role: "assistant", content: "📄 Opening PDF..." };
    chat.messages.push(message);
    activeChatId = chat.id;
    localStorage.setItem(ACTIVE_CHAT_KEY, chat.id);
    upsertChat(chat);
    renderMessages(chat.messages);

    try {
        const summary = await ipcRenderer.invoke("summarize-pdf");
        chat.messages[chat.messages.length - 1] = { role: "assistant", content: summary };
        upsertChat(chat);
        renderMessages(chat.messages);
    } catch (err) {
        chat.messages[chat.messages.length - 1] = { role: "assistant", content: `⚠️ ${err.message}` };
        upsertChat(chat);
        renderMessages(chat.messages);
    }
}

function startVoice() {
    if (!("webkitSpeechRecognition" in window)) {
        alert("Speech Recognition not supported.");
        return;
    }

    const recognition = new webkitSpeechRecognition();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.start();
    recognition.onresult = function (event) {
        document.getElementById("msg").value = event.results[0][0].transcript;
        sendMessage();
    };
}

function showPrivacy() {
    alert(`🔒 Privacy Dashboard\n\nStored Memories: ${Object.keys(memory).length}\nAI: Local (Ollama)\nNo Cloud Storage\nChat Saved Locally`);
}

function aboutLuna() {
    alert(`🌙 Luna AI\n\nVersion 2.0\nDesktop AI Assistant\n\nFeatures\n✔ Local AI\n✔ PDF Summary\n✔ Screenshot\n✔ System Info\n✔ File Search\n✔ Folder Management\n✔ Voice\n✔ Memory\n✔ Desktop Automation\n\nBuilt With\nElectron\nNode.js\nOllama\nQwen2.5\n\nCreated By Raj`);
}

function toggleTheme() {
    document.body.classList.toggle("light");
}

function startApp() {
    document.getElementById("welcome").style.display = "none";
    document.getElementById("setup").style.display = "flex";
}

function saveSetup() {
    const user = document.getElementById("userName").value.trim();
    const assistant = document.getElementById("assistantName").value.trim();
    const language = document.getElementById("language").value;

    localStorage.setItem("userName", user);
    localStorage.setItem("assistantName", assistant);
    localStorage.setItem("language", language);

    document.getElementById("setup").style.display = "none";
    document.getElementById("chat").style.display = "grid";

    ensureStarterChat();
    const chat = getActiveChat();
    renderMessages(chat.messages || []);
}

window.onload = () => {
    ensureStarterChat();
    renderUploadPreview();
    renderChatHistory();

    const chat = getActiveChat();
    if (chat) {
        renderMessages(chat.messages || []);
    }

    const input = document.getElementById("msg");
    const sendBtn = document.getElementById("sendBtn");
    const voiceBtn = document.getElementById("voiceBtn");
    const sidebarToggle = document.getElementById("sidebarToggle");
    const mobileSidebarToggle = document.getElementById("mobileSidebarToggle");
    const historySearch = document.getElementById("historySearch");
    const uploadPreview = document.getElementById("uploadPreview");
    const fileInput = document.getElementById("fileInput");

    input.addEventListener("input", updateAutoGrow);
    input.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            sendMessage();
        }

        if (event.key === "Enter" && event.shiftKey) {
            event.preventDefault();
            const start = input.selectionStart;
            const end = input.selectionEnd;
            input.value = `${input.value.slice(0, start)}\n${input.value.slice(end)}`;
            input.setSelectionRange(start + 1, start + 1);
            updateAutoGrow();
        }
    });

    sendBtn.addEventListener("click", sendMessage);
    voiceBtn.addEventListener("click", startVoice);
    sidebarToggle.addEventListener("click", () => toggleSidebar());
    mobileSidebarToggle.addEventListener("click", () => toggleSidebar(true));
    historySearch.addEventListener("input", renderChatHistory);

    fileInput.addEventListener("change", (event) => {
        handleFileSelection(event.target.files);
        fileInput.value = "";
    });

    ["dragenter", "dragover"].forEach((eventName) => {
        uploadPreview.addEventListener(eventName, (event) => {
            event.preventDefault();
            uploadPreview.classList.add("drag-over");
        });
    });

    ["dragleave", "drop"].forEach((eventName) => {
        uploadPreview.addEventListener(eventName, (event) => {
            event.preventDefault();
            uploadPreview.classList.remove("drag-over");
        });
    });

    uploadPreview.addEventListener("drop", (event) => {
        if (event.dataTransfer?.files?.length) {
            handleFileSelection(event.dataTransfer.files);
        }
    });

    ipcRenderer.on("file-not-found", () => {
        const box = document.getElementById("messages");
        const entry = document.createElement("div");
        entry.className = "message ai";
        entry.innerHTML = '<div class="message-body">📄 File not found.</div>';
        box.appendChild(entry);
        box.scrollTop = box.scrollHeight;
    });

    updateAutoGrow();
};