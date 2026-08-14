
const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const { exec } = require("child_process");
const axios = require("axios");
const fs = require("fs");
const path = require("path");
const os = require("os");
const pdfParse = require("pdf-parse");
const mammoth = require("mammoth");
const PDFDocument = require("pdfkit");
const screenshot = require("screenshot-desktop");

function createWindow() {

    const win = new BrowserWindow({
        width: 1200,
        height: 750,
        minWidth: 960,
        minHeight: 600,
        autoHideMenuBar: true,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            enableRemoteModule: false,
            webviewTag: false,
            experimentalFeatures: true,
            enableBlinkFeatures: "SpeechRecognition,MediaStream",
        }
    });

    win.webContents.session.setPermissionRequestHandler((webContents, permission, callback) => {
        if (permission === "media" || permission === "microphone" || permission === "camera") {
            callback(true);
        } else {
            callback(false);
        }
    });

    win.loadFile("index.html");

}

// ---------------- OPEN APPS ----------------

ipcMain.on("open-calculator", () => {
    exec("calc");
});

ipcMain.on("open-notepad", () => {
    exec("notepad");
});

// Open Chrome
ipcMain.on("open-chrome", () => {
    exec("start chrome");
});

// Open Website
ipcMain.on("open-website", (event, url) => {
    exec(`start ${url}`);
});
// Open File Explorer
ipcMain.on("open-files", () => {
    exec("explorer");
});
// Find File
// Find File
ipcMain.on("find-file", async (event, fileName) => {

    const folders = [
        path.join(os.homedir(), "Desktop"),
        path.join(os.homedir(), "Documents"),
        path.join(os.homedir(), "Downloads")
    ];

    function search(dir){

        try{

            const files = fs.readdirSync(dir);

            for(const file of files){

                const fullPath = path.join(dir, file);

                const stat = fs.statSync(fullPath);

                if(stat.isDirectory()){

                    const result = search(fullPath);

                    if(result) return result;

                }

                else if(file.toLowerCase().includes(fileName.toLowerCase())){

                    return fullPath;

                }

            }

        }catch(e){}

        return null;

    }

    let found = null;

    for(const folder of folders){

        found = search(folder);

        if(found) break;

    }

    if(found){

        exec(`explorer /select,"${found}"`);

    }else{

        event.reply("file-not-found");

    }

});
// Create Folder
ipcMain.handle("create-folder", async (event, folderName) => {

    console.log("Folder Name:", folderName);

    try{

        const desktop = path.join(os.homedir(), "Desktop");
        const folderPath = path.join(desktop, folderName);

        console.log("Desktop:", desktop);
        console.log("Folder Path:", folderPath);

        if(!fs.existsSync(folderPath)){

            fs.mkdirSync(folderPath);

            return `✅ Folder "${folderName}" created successfully.`;

        }

        return "⚠️ Folder already exists.";

    }
    catch(err){

        return "❌ " + err.message;

    }

});

// Delete Folder
ipcMain.handle("delete-folder", async (event, folderName) => {

    try{

        const desktop = path.join(os.homedir(), "Desktop");
        const folderPath = path.join(desktop, folderName);

        if(fs.existsSync(folderPath)){

            fs.rmSync(folderPath, { recursive: true, force: true });

            return `🗑️ Folder "${folderName}" deleted successfully.`;

        }

        return "❌ Folder not found.";

    }
    catch(err){

        return "❌ " + err.message;

    }

});
// ---------------- SCREENSHOT ----------------

ipcMain.handle("take-screenshot", async () => {

    try{

        const desktop = path.join(os.homedir(), "Desktop");

        const file = path.join(desktop, "Luna_Screenshot.png");

        await screenshot({
            filename: file
        });

        return "✅ Screenshot saved on Desktop.";

    }
    catch(err){

        return "❌ " + err.message;

    }

});
// ---------------- SYSTEM INFO ----------------

ipcMain.handle("system-info", async () => {

    const info = `
💻 OS : ${os.type()} ${os.release()}

🖥 Hostname : ${os.hostname()}

🧠 CPU : ${os.cpus()[0].model}

⚡ Architecture : ${os.arch()}

💾 RAM : ${(os.totalmem()/1024/1024/1024).toFixed(2)} GB
`;

    return info;

});

// ---------------- AI CHAT ----------------

ipcMain.handle("ask-ai", async (event, prompt) => {

    try {

        const response = await axios.post(
            "http://127.0.0.1:11434/api/generate",
            {
                model: "qwen2.5:0.5b",
                prompt: `
You are Luna AI.

Rules:

- Answer in markdown.
- If user asks for code, ALWAYS use triple backticks.
- Keep answers short.
- Maximum 200 words.
- Never write long essays.
- Format neatly.

User Question:

${prompt}
`,
                stream: false
            }
        );

        return response.data.response;

    }
    catch (err) {

    console.error("AI ERROR:", err);

    if (err.response) {
        console.error("Response:", err.response.data);
        return "❌ AI Error: " + JSON.stringify(err.response.data);
    }

    return "❌ AI Error: " + err.message;

}
});

// ---------------- PDF SUMMARY ----------------

ipcMain.handle("summarize-pdf", async () => {

    try {

        const result = await dialog.showOpenDialog({
            properties: ["openFile"],
            filters: [
                {
                    name: "PDF Files",
                    extensions: ["pdf"]
                }
            ]
        });

        if (result.canceled) {

            return "No PDF Selected.";

        }

        const file = result.filePaths[0];

        const buffer = fs.readFileSync(file);

        const pdf = await pdfParse(buffer);

        const response = await axios.post(
            "http://127.0.0.1:11434/api/generate",
            {
                model: "qwen2.5:0.5b",
                prompt: `
You are an AI assistant.

Read the following PDF and return ONLY:

Title:
2 line overview

Key Points:
• Point 1
• Point 2
• Point 3
• Point 4
• Point 5

Keep the answer under 200 words.

PDF:

${pdf.text}
`,
          
                stream: false
            }
        );

        return response.data.response;

    }
    catch (err) {

        return "❌ PDF Error : " + err.message;

    }

});

// ---------------- READY ----------------
// Save Chat
ipcMain.handle("save-chat", async (event, chat) => {

    const file = path.join(app.getPath("userData"), "chat.json");

    fs.writeFileSync(file, JSON.stringify(chat));

    return true;

});

// Load Chat
ipcMain.handle("load-chat", async () => {

    const file = path.join(app.getPath("userData"), "chat.json");

    if(fs.existsSync(file)){

        return JSON.parse(fs.readFileSync(file));

    }

    return "";

});


ipcMain.handle("save-settings", async (event, settings)=>{

    const file = path.join(
        app.getPath("userData"),
        "settings.json"
    );

    fs.writeFileSync(
        file,
        JSON.stringify(settings,null,2)
    );

    return true;

});

ipcMain.handle("load-settings", async()=>{

    const file = path.join(
        app.getPath("userData"),
        "settings.json"
    );

    if(fs.existsSync(file)){

        return JSON.parse(
            fs.readFileSync(file)
        );

    }

    return {

        user:"",

        assistant:"Luna",

        language:"English",

        theme:"Dark"

    };

});

// ---------------- MEMORY ----------------

ipcMain.handle("save-memory",async(event,memory)=>{

    const file=path.join(

        app.getPath("userData"),

        "memory.json"

    );

    fs.writeFileSync(

        file,

        JSON.stringify(memory,null,2)

    );

    return true;

});

ipcMain.handle("load-memory",async()=>{

    const file=path.join(

        app.getPath("userData"),

        "memory.json"

    );

    if(fs.existsSync(file)){

        return JSON.parse(

            fs.readFileSync(file)

        );

    }

    return {};

});

ipcMain.handle("clear-memory",async()=>{

    const file=path.join(

        app.getPath("userData"),

        "memory.json"

    );

    if(fs.existsSync(file)){

        fs.unlinkSync(file);

    }

    return true;

});

// ---------------- HISTORY ----------------

ipcMain.handle("clear-history",async()=>{

    const file=path.join(

        app.getPath("userData"),

        "chat.json"

    );

    if(fs.existsSync(file)){

        fs.unlinkSync(file);

    }

    return true;

});

// ---------------- OPEN VSCODE ----------------

ipcMain.on("open-vscode",()=>{

    exec("code");

});

// ---------------- OPEN SPOTIFY ----------------

ipcMain.on("open-spotify",()=>{

    exec("start spotify");

});

// ---------------- OPEN CHATGPT ----------------

ipcMain.on("open-chatgpt",()=>{

    exec("start https://chat.openai.com");

});

// ---------------- DATE TIME ----------------

ipcMain.handle("current-time",()=>{

    return new Date().toLocaleString();

});

// ---------------- SYSTEM STORAGE ----------------

ipcMain.handle("storage-info",()=>{

    return {

        hostname:os.hostname(),

        cpu:os.cpus()[0].model,

        ram:(os.totalmem()/1024/1024/1024).toFixed(2),

        platform:os.platform(),

        arch:os.arch()

    };

});

// ---------------- ABOUT ----------------

ipcMain.handle("app-version",()=>{

    return {

        version:"2.0",

        model:"Qwen2.5",

        ai:"Ollama",

        author:"Raj"

    };

});
// Open Email



app.whenReady().then(() => {

    createWindow();

});

app.on("window-all-closed", () => {

    if (process.platform !== "darwin") {

        app.quit();

    }

});
// ---------------- OPEN EMAIL ----------------

ipcMain.on("open-email", () => {
    exec("start https://mail.google.com");
});
// ---------------- EMAIL ----------------

ipcMain.on("compose-email", () => {

    exec("start https://mail.google.com/mail/?view=cm&fs=1&tf=1");

});