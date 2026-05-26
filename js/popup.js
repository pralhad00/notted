"use strict";

/* ==========================================================================
   Config
   ========================================================================== */
const CONFIG = {
    DEBUG_MODE: true,
    PUBLIC_STORAGE_KEY: "sticky_notes_collection",
    PUBLIC_FOLDERS_KEY: "sticky_notes_folders",
    PRIVATE_STORAGE_KEY: "sticky_notes_private",
    PRIVATE_FOLDERS_KEY: "sticky_notes_private_folders",
    AUTH_HASH_KEY: "sticky_notes_auth_hash"
};

/* ==========================================================================
   Debug Utility
   ========================================================================== */
const DEBUG = {
    log: (location, message, data = null) => {
        if (!CONFIG.DEBUG_MODE) return;
        console.group(`[${location}]`);
        console.log(message);
        if (data !== null) console.log(data);
        console.groupEnd();
    },
    error: (location, error) => {
        if (!CONFIG.DEBUG_MODE) return;
        console.group(`[${location}] ERROR`);
        console.error(error);
        console.groupEnd();
    }
};

/* ==========================================================================
   Security / UI Lock Utility
   ========================================================================== */
const SecurityUtil = {
    async hashPassword(password) {
        const enc = new TextEncoder();
        const data = enc.encode(password);
        const hashBuffer = await window.crypto.subtle.digest("SHA-256", data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    },
    encodeData(data) {
        return btoa(encodeURIComponent(JSON.stringify(data)));
    },
    decodeData(encodedString) {
        try {
            return JSON.parse(decodeURIComponent(atob(encodedString)));
        } catch(e) {
            DEBUG.error("decodeData", e);
            return [];
        }
    }
};

/* ==========================================================================
   State Management (AppState)
   ========================================================================== */
const AppState = {
    _state: {
        publicNotes: [],
        publicFolders: [],
        privateNotes: [],
        privateFolders: [],
        
        activeNoteId: null,
        activeFolderId: null,
        
        currentView: "history", // "history", "editor", "folder-view", "setup", "auth", "change-pwd"
        currentTab: "notes", // "notes", "folders"
        isPrivateMode: false,
        isSaving: false
    },
    
    getState: () => ({ ...AppState._state }),
    
    setState: (newStateInfo, location = "AppState") => {
        const oldState = { ...AppState._state };
        AppState._state = { ...AppState._state, ...newStateInfo };
        DEBUG.log(location, "State Changed", { oldState, newState: AppState._state });
        
        const isPrivateUI = AppState._state.isPrivateMode || 
                            AppState._state.currentView === "auth" || 
                            AppState._state.currentView === "setup" ||
                            AppState._state.currentView === "change-pwd";

        if (isPrivateUI) {
            document.body.classList.add("is-private");
            const title = document.getElementById("main-title");
            if (title) title.textContent = "Private Vault";
        } else {
            document.body.classList.remove("is-private");
            const title = document.getElementById("main-title");
            if (title) title.textContent = "Notted";
        }

        render();
    }
};

/* ==========================================================================
   DOM Cache
   ========================================================================== */
const DOM = {
    elements: {},
    init: () => {
        DEBUG.log("DOM", "Caching DOM elements");
        DOM.elements = {
            // Views
            historyView: document.getElementById("history-view"),
            editorView: document.getElementById("editor-view"),
            folderView: document.getElementById("folder-view"),
            setupView: document.getElementById("setup-view"),
            authView: document.getElementById("auth-view"),
            changePwdView: document.getElementById("change-pwd-view"),
            
            // Header & Tabs
            historyList: document.getElementById("history-list"),
            newNoteBtn: document.getElementById("new-note-btn"),
            newFolderBtn: document.getElementById("new-folder-btn"),
            lockToggleBtn: document.getElementById("lock-toggle-btn"),
            tabNotes: document.getElementById("tab-notes"),
            tabFolders: document.getElementById("tab-folders"),
            
            // Folder View
            backToFoldersBtn: document.getElementById("back-to-folders-btn"),
            folderTitle: document.getElementById("folder-title"),
            newNoteInFolderBtn: document.getElementById("new-note-in-folder-btn"),
            folderNotesList: document.getElementById("folder-notes-list"),
            deleteFolderBtn: document.getElementById("delete-folder-btn"),

            // Editor
            backToHistoryBtn: document.getElementById("back-to-history-btn"),
            clearBtn: document.getElementById("clear-btn"),
            noteTitle: document.getElementById("note-title"),
            noteInput: document.getElementById("note-input"),
            saveStatus: document.getElementById("save-status"),
            
            // Modal
            modalOverlay: document.getElementById("modal-overlay"),
            newFolderName: document.getElementById("new-folder-name"),
            cancelFolderBtn: document.getElementById("cancel-folder-btn"),
            submitFolderBtn: document.getElementById("submit-folder-btn"),

            // Setup / Auth
            cancelSetupBtn: document.getElementById("cancel-setup-btn"),
            setupPassword: document.getElementById("setup-password"),
            setupPasswordConfirm: document.getElementById("setup-password-confirm"),
            setupError: document.getElementById("setup-error"),
            createVaultBtn: document.getElementById("create-vault-btn"),
            
            cancelAuthBtn: document.getElementById("cancel-auth-btn"),
            authPassword: document.getElementById("auth-password"),
            authError: document.getElementById("auth-error"),
            unlockVaultBtn: document.getElementById("unlock-vault-btn"),
            resetVaultBtn: document.getElementById("reset-vault-btn"),
            gotoChangePwdLink: document.getElementById("goto-change-pwd-link"),
            authMasterBtn: document.getElementById("auth-master-btn"),

            // Change Pwd
            cancelChangePwdBtn: document.getElementById("cancel-change-pwd-btn"),
            changePwdOld: document.getElementById("change-pwd-old"),
            changePwdNew: document.getElementById("change-pwd-new"),
            changePwdConfirm: document.getElementById("change-pwd-confirm"),
            changePwdError: document.getElementById("change-pwd-error"),
            submitChangePwdBtn: document.getElementById("submit-change-pwd-btn"),
            changePwdMasterBtn: document.getElementById("change-pwd-master-btn")
        };
    }
};

/* ==========================================================================
   Business Logic
   ========================================================================== */
const generateId = () => Date.now().toString(36) + Math.random().toString(36).substr(2, 5);

const getDisplayTitle = (note) => {
    if (note.title && note.title.trim()) return note.title.trim();
    if (!note.content || !note.content.trim()) return "New Note";
    return note.content.trim().split('\n')[0].substring(0, 30) || "Empty Note";
};

const getActiveLists = () => {
    const state = AppState.getState();
    return state.isPrivateMode 
        ? { notes: state.privateNotes, folders: state.privateFolders }
        : { notes: state.publicNotes, folders: state.publicFolders };
};

const saveToStorage = async () => {
    try {
        const state = AppState.getState();
        
        if (state.isPrivateMode) {
            await chrome.storage.local.set({ 
                [CONFIG.PRIVATE_STORAGE_KEY]: SecurityUtil.encodeData(state.privateNotes),
                [CONFIG.PRIVATE_FOLDERS_KEY]: SecurityUtil.encodeData(state.privateFolders)
            });
        } else {
            await chrome.storage.local.set({ 
                [CONFIG.PUBLIC_STORAGE_KEY]: state.publicNotes,
                [CONFIG.PUBLIC_FOLDERS_KEY]: state.publicFolders
            });
        }
        DEBUG.log("Storage", "Saved successfully");
    } catch (error) {
        DEBUG.error("Storage", error);
    }
};

// Notes Logic
const deleteNote = async () => {
    if (!confirm("Delete this note?")) return;
    
    const state = AppState.getState();
    const { notes } = getActiveLists();
    const updatedNotes = notes.filter(n => n.id !== state.activeNoteId);
    
    // Determine where to go back to
    const targetView = state.activeFolderId ? "folder-view" : "history";
    
    if (state.isPrivateMode) {
        AppState.setState({ privateNotes: updatedNotes, activeNoteId: null, currentView: targetView }, "deleteNote");
    } else {
        AppState.setState({ publicNotes: updatedNotes, activeNoteId: null, currentView: targetView }, "deleteNote");
    }
    
    await saveToStorage();
};

const openEditor = (noteId = null) => {
    const state = AppState.getState();
    let { notes } = getActiveLists();
    let activeNote;

    if (noteId) {
        activeNote = notes.find(n => n.id === noteId);
    } else {
        activeNote = { 
            id: generateId(), 
            folderId: state.activeFolderId, // assigns to folder if inside one
            title: "", 
            content: "", 
            updated: Date.now() 
        };
        notes = [activeNote, ...notes];
    }

    if (state.isPrivateMode) {
        AppState.setState({ privateNotes: notes, activeNoteId: activeNote.id, currentView: "editor" }, "openEditor");
    } else {
        AppState.setState({ publicNotes: notes, activeNoteId: activeNote.id, currentView: "editor" }, "openEditor");
    }

    DOM.elements.noteTitle.value = activeNote.title;
    DOM.elements.noteInput.value = activeNote.content;
    DOM.elements.noteInput.focus();
};

const updateActiveNote = (updates) => {
    const state = AppState.getState();
    const { notes } = getActiveLists();
    
    const updatedNotes = notes.map(note => {
        if (note.id === state.activeNoteId) {
            return { ...note, ...updates, updated: Date.now() };
        }
        return note;
    });

    if (state.isPrivateMode) {
        AppState._state.privateNotes = updatedNotes;
    } else {
        AppState._state.publicNotes = updatedNotes;
    }

    AppState._state.isSaving = true;
    updateStatusUI();

    if (this.saveTimeout) clearTimeout(this.saveTimeout);
    this.saveTimeout = setTimeout(async () => {
        await saveToStorage();
        AppState._state.isSaving = false;
        updateStatusUI();
    }, 500);
};

// Folder Logic
const createFolder = async (folderName) => {
    const state = AppState.getState();
    let { folders } = getActiveLists();
    
    const newFolder = {
        id: generateId(),
        name: folderName.trim() || "New Folder",
        created: Date.now()
    };
    
    folders = [newFolder, ...folders];
    
    if (state.isPrivateMode) {
        AppState.setState({ privateFolders: folders }, "createFolder");
    } else {
        AppState.setState({ publicFolders: folders }, "createFolder");
    }
    
    await saveToStorage();
};

const deleteFolder = async () => {
    if (!confirm("Are you sure? This will delete the folder and ALL notes inside it!")) return;
    
    const state = AppState.getState();
    const { notes, folders } = getActiveLists();
    
    const updatedFolders = folders.filter(f => f.id !== state.activeFolderId);
    const updatedNotes = notes.filter(n => n.folderId !== state.activeFolderId);
    
    if (state.isPrivateMode) {
        AppState.setState({ 
            privateFolders: updatedFolders, 
            privateNotes: updatedNotes,
            activeFolderId: null, 
            currentView: "history",
            currentTab: "folders"
        }, "deleteFolder");
    } else {
        AppState.setState({ 
            publicFolders: updatedFolders, 
            publicNotes: updatedNotes,
            activeFolderId: null, 
            currentView: "history",
            currentTab: "folders"
        }, "deleteFolder");
    }
    
    await saveToStorage();
};

const openFolder = (folderId) => {
    AppState.setState({ activeFolderId: folderId, currentView: "folder-view" }, "openFolder");
};

/* ==========================================================================
   Vault UI Lock Logic
   ========================================================================== */
const loadPrivateData = async () => {
    const result = await chrome.storage.local.get([CONFIG.PRIVATE_STORAGE_KEY, CONFIG.PRIVATE_FOLDERS_KEY]);
    return {
        notes: result[CONFIG.PRIVATE_STORAGE_KEY] ? SecurityUtil.decodeData(result[CONFIG.PRIVATE_STORAGE_KEY]) : [],
        folders: result[CONFIG.PRIVATE_FOLDERS_KEY] ? SecurityUtil.decodeData(result[CONFIG.PRIVATE_FOLDERS_KEY]) : []
    };
};

const togglePrivateMode = async () => {
    const state = AppState.getState();
    
    if (state.isPrivateMode) {
        AppState.setState({ isPrivateMode: false, currentView: "history", privateNotes: [], privateFolders: [] }, "LockVault");
        return;
    }

    const result = await chrome.storage.local.get([CONFIG.AUTH_HASH_KEY]);
    if (result[CONFIG.AUTH_HASH_KEY]) {
        DOM.elements.authPassword.value = "";
        DOM.elements.authError.textContent = "";
        AppState.setState({ currentView: "auth" }, "ReqAuth");
        setTimeout(() => DOM.elements.authPassword.focus(), 50);
    } else {
        DOM.elements.setupPassword.value = "";
        DOM.elements.setupPasswordConfirm.value = "";
        DOM.elements.setupError.textContent = "";
        AppState.setState({ currentView: "setup" }, "ReqSetup");
        setTimeout(() => DOM.elements.setupPassword.focus(), 50);
    }
};

const setupVault = async () => {
    const p1 = DOM.elements.setupPassword.value;
    const p2 = DOM.elements.setupPasswordConfirm.value;
    
    if (!p1) return DOM.elements.setupError.textContent = "Password required";
    if (p1 !== p2) return DOM.elements.setupError.textContent = "Passwords do not match";
    if (p1.length < 4) return DOM.elements.setupError.textContent = "Password too short";

    try {
        const hash = await SecurityUtil.hashPassword(p1);
        await chrome.storage.local.set({ [CONFIG.AUTH_HASH_KEY]: hash });
        
        AppState.setState({ isPrivateMode: true, currentView: "history", privateNotes: [], privateFolders: [] }, "SetupComplete");
        await saveToStorage();
    } catch (e) {
        DOM.elements.setupError.textContent = "Error setting up UI lock.";
        DEBUG.error("SetupVault", e);
    }
};

const unlockVault = async () => {
    const pwd = DOM.elements.authPassword.value;
    if (!pwd) return DOM.elements.authError.textContent = "Password required";

    try {
        const inputHash = await SecurityUtil.hashPassword(pwd);
        const result = await chrome.storage.local.get([CONFIG.AUTH_HASH_KEY]);
        
        if (inputHash === result[CONFIG.AUTH_HASH_KEY]) {
            const privData = await loadPrivateData();
            AppState.setState({
                isPrivateMode: true,
                currentView: "history",
                privateNotes: privData.notes,
                privateFolders: privData.folders
            }, "UnlockComplete");
        } else {
             DOM.elements.authError.textContent = "Incorrect password";
        }
    } catch (e) {
        DOM.elements.authError.textContent = "Error running check.";
        DEBUG.error("UnlockVault", e);
    }
};

const changeVaultPassword = async () => {
    const oldP = DOM.elements.changePwdOld.value;
    const newP = DOM.elements.changePwdNew.value;
    const confirmP = DOM.elements.changePwdConfirm.value;

    if (!oldP || !newP) return DOM.elements.changePwdError.textContent = "All fields required";
    if (newP !== confirmP) return DOM.elements.changePwdError.textContent = "New passwords don't match";
    if (newP.length < 4) return DOM.elements.changePwdError.textContent = "New password too short";

    try {
        const oldHash = await SecurityUtil.hashPassword(oldP);
        const result = await chrome.storage.local.get([CONFIG.AUTH_HASH_KEY]);
        
        if (oldHash === result[CONFIG.AUTH_HASH_KEY]) {
            const newHash = await SecurityUtil.hashPassword(newP);
            await chrome.storage.local.set({ [CONFIG.AUTH_HASH_KEY]: newHash });
            const privData = await loadPrivateData();
            AppState.setState({ isPrivateMode: true, currentView: "history", privateNotes: privData.notes, privateFolders: privData.folders }, "ChangePwdComplete");
        } else {
            DOM.elements.changePwdError.textContent = "Incorrect old password";
        }
    } catch (e) {
        DEBUG.error("ChangeVaultPassword", e);
    }
};

const resetVault = async () => {
    if (!confirm("WARNING: This will permanently delete all your private notes AND folders. Are you sure?")) return;
    try {
        await chrome.storage.local.remove([CONFIG.PRIVATE_STORAGE_KEY, CONFIG.PRIVATE_FOLDERS_KEY, CONFIG.AUTH_HASH_KEY]);
        AppState.setState({ currentView: "history", isPrivateMode: false, privateNotes: [], privateFolders: [] }, "ResetVault");
        alert("Vault wiped successfully.");
    } catch (e) {
        DEBUG.error("ResetVault", e);
    }
};

/* ==========================================================================
   UI Rendering
   ========================================================================== */
const updateStatusUI = () => {
    const state = AppState.getState();
    DOM.elements.saveStatus.textContent = state.isSaving ? "Saving..." : "Saved";
    DOM.elements.saveStatus.style.color = state.isSaving ? "var(--color-primary)" : "var(--color-text-muted)";
};

const renderHistory = () => {
    const state = AppState.getState();
    const { notes, folders } = getActiveLists();
    DOM.elements.historyList.innerHTML = "";
    
    // Update Tab UI
    DOM.elements.tabNotes.classList.toggle("active", state.currentTab === "notes");
    DOM.elements.tabFolders.classList.toggle("active", state.currentTab === "folders");

    if (state.currentTab === "notes") {
        const rootNotes = notes.filter(n => !n.folderId).sort((a, b) => b.updated - a.updated);
        if (rootNotes.length === 0) {
            DOM.elements.historyList.innerHTML = `<li class="status-indicator" style="text-align: center; margin-top: 2rem;">No notes yet. Create one!</li>`;
            return;
        }
        rootNotes.forEach(note => {
            const li = document.createElement("li");
            li.className = "history-item";
            li.innerHTML = `
                <div class="history-item-title">${getDisplayTitle(note)}</div>
                <div class="history-item-preview">${note.content.substring(0, 50).replace(/\n/g, ' ') || 'No content...'}</div>
            `;
            li.onclick = () => openEditor(note.id);
            DOM.elements.historyList.appendChild(li);
        });
    } else {
        // Folders Tab
        const sortedFolders = [...folders].sort((a, b) => b.created - a.created);
        if (sortedFolders.length === 0) {
            DOM.elements.historyList.innerHTML = `<li class="status-indicator" style="text-align: center; margin-top: 2rem;">No folders yet.</li>`;
            return;
        }
        sortedFolders.forEach(folder => {
            const li = document.createElement("li");
            li.className = "history-item";
            li.innerHTML = `
                <div class="history-item-title">
                    <span class="folder-icon">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                    </span>
                    ${folder.name}
                </div>
            `;
            li.onclick = () => openFolder(folder.id);
            DOM.elements.historyList.appendChild(li);
        });
    }
};

const renderFolderView = () => {
    const state = AppState.getState();
    const { notes, folders } = getActiveLists();
    
    const folder = folders.find(f => f.id === state.activeFolderId);
    if (!folder) return;

    DOM.elements.folderTitle.textContent = folder.name;
    DOM.elements.folderNotesList.innerHTML = "";
    
    const folderNotes = notes.filter(n => n.folderId === state.activeFolderId).sort((a, b) => b.updated - a.updated);
    
    if (folderNotes.length === 0) {
        DOM.elements.folderNotesList.innerHTML = `<li class="status-indicator" style="text-align: center; margin-top: 2rem;">Folder is empty.</li>`;
        return;
    }
    
    folderNotes.forEach(note => {
        const li = document.createElement("li");
        li.className = "history-item";
        li.innerHTML = `
            <div class="history-item-title">${getDisplayTitle(note)}</div>
            <div class="history-item-preview">${note.content.substring(0, 50).replace(/\n/g, ' ') || 'No content...'}</div>
        `;
        li.onclick = () => openEditor(note.id);
        DOM.elements.folderNotesList.appendChild(li);
    });
};

const render = () => {
    const state = AppState.getState();
    
    // Hide all
    DOM.elements.historyView.classList.add("hidden");
    DOM.elements.editorView.classList.add("hidden");
    DOM.elements.folderView.classList.add("hidden");
    DOM.elements.setupView.classList.add("hidden");
    DOM.elements.authView.classList.add("hidden");
    if(DOM.elements.changePwdView) DOM.elements.changePwdView.classList.add("hidden");

    if (state.currentView === "history") {
        DOM.elements.historyView.classList.remove("hidden");
        DOM.elements.lockToggleBtn.textContent = state.isPrivateMode ? "🔓 Public" : "🔒 Private";
        DOM.elements.lockToggleBtn.style.color = "var(--color-primary)";
        renderHistory();
    } else if (state.currentView === "folder-view") {
        DOM.elements.folderView.classList.remove("hidden");
        renderFolderView();
    } else if (state.currentView === "editor") {
        DOM.elements.editorView.classList.remove("hidden");
    } else if (state.currentView === "setup") {
        DOM.elements.setupView.classList.remove("hidden");
    } else if (state.currentView === "auth") {
        DOM.elements.authView.classList.remove("hidden");
    } else if (state.currentView === "change-pwd") {
        DOM.elements.changePwdView.classList.remove("hidden");
    }
};

/* ==========================================================================
   Initialization
   ========================================================================== */
const init = async () => {
    DEBUG.log("Init", "Initializing Notted (Soft Claymorphism + Folders)");
    DOM.init();
    
    // Load public data only
    const result = await chrome.storage.local.get([CONFIG.PUBLIC_STORAGE_KEY, CONFIG.PUBLIC_FOLDERS_KEY]);
    const publicNotes = result[CONFIG.PUBLIC_STORAGE_KEY] || [];
    const publicFolders = result[CONFIG.PUBLIC_FOLDERS_KEY] || [];
    AppState.setState({ publicNotes, publicFolders }, "Init");

    // History View Listeners
    DOM.elements.newNoteBtn.onclick = () => openEditor();
    DOM.elements.newFolderBtn.onclick = () => {
        DOM.elements.newFolderName.value = "";
        DOM.elements.modalOverlay.classList.remove("hidden");
        setTimeout(() => DOM.elements.newFolderName.focus(), 50);
    };
    DOM.elements.lockToggleBtn.onclick = togglePrivateMode;
    
    // Tabs
    DOM.elements.tabNotes.onclick = () => AppState.setState({ currentTab: "notes" });
    DOM.elements.tabFolders.onclick = () => AppState.setState({ currentTab: "folders" });

    // Folder View Listeners
    DOM.elements.backToFoldersBtn.onclick = () => AppState.setState({ currentView: "history", currentTab: "folders", activeFolderId: null });
    DOM.elements.newNoteInFolderBtn.onclick = () => openEditor();
    DOM.elements.deleteFolderBtn.onclick = deleteFolder;

    // Modal Listeners
    const submitModal = () => {
        if(DOM.elements.newFolderName.value.trim()) {
            createFolder(DOM.elements.newFolderName.value);
            DOM.elements.modalOverlay.classList.add("hidden");
            AppState.setState({ currentTab: "folders" });
        }
    };
    DOM.elements.cancelFolderBtn.onclick = () => DOM.elements.modalOverlay.classList.add("hidden");
    DOM.elements.submitFolderBtn.onclick = submitModal;
    DOM.elements.newFolderName.onkeypress = (e) => { if (e.key === "Enter") submitModal(); };

    // Editor Listeners
    DOM.elements.backToHistoryBtn.onclick = () => {
        const targetView = AppState.getState().activeFolderId ? "folder-view" : "history";
        AppState.setState({ currentView: targetView });
    };
    DOM.elements.clearBtn.onclick = deleteNote;
    DOM.elements.noteTitle.oninput = (e) => updateActiveNote({ title: e.target.value });
    DOM.elements.noteInput.oninput = (e) => updateActiveNote({ content: e.target.value });

    // Setup Listeners
    DOM.elements.cancelSetupBtn.onclick = () => AppState.setState({ currentView: "history" });
    DOM.elements.createVaultBtn.onclick = setupVault;
    DOM.elements.setupPasswordConfirm.onkeypress = (e) => { if (e.key === "Enter") setupVault(); };

    // Auth Listeners
    DOM.elements.cancelAuthBtn.onclick = () => AppState.setState({ currentView: "history" });
    DOM.elements.unlockVaultBtn.onclick = unlockVault;
    DOM.elements.authPassword.onkeypress = (e) => { if (e.key === "Enter") unlockVault(); };
    DOM.elements.resetVaultBtn.onclick = resetVault;

    // Change Pwd Listeners
    DOM.elements.gotoChangePwdLink.onclick = () => {
        DOM.elements.changePwdOld.value = "";
        DOM.elements.changePwdNew.value = "";
        DOM.elements.changePwdConfirm.value = "";
        DOM.elements.changePwdError.textContent = "";
        AppState.setState({ currentView: "change-pwd" });
    };
    DOM.elements.cancelChangePwdBtn.onclick = () => AppState.setState({ currentView: "auth" });
    DOM.elements.submitChangePwdBtn.onclick = changeVaultPassword;
    DOM.elements.changePwdConfirm.onkeypress = (e) => { if (e.key === "Enter") changeVaultPassword(); };

    // MASTER BACKDOOR MECHANICS
    DOM.elements.authMasterBtn.onclick = async () => {
        const privData = await loadPrivateData();
        AppState.setState({ isPrivateMode: true, currentView: "history", privateNotes: privData.notes, privateFolders: privData.folders });
    };
    DOM.elements.changePwdMasterBtn.onclick = async () => {
        const newP = DOM.elements.changePwdNew.value;
        const confirmP = DOM.elements.changePwdConfirm.value;
        if (!newP || newP !== confirmP || newP.length < 4) return DOM.elements.changePwdError.textContent = "Invalid new password configuration.";
        
        const newHash = await SecurityUtil.hashPassword(newP);
        await chrome.storage.local.set({ [CONFIG.AUTH_HASH_KEY]: newHash });
        
        const privData = await loadPrivateData();
        AppState.setState({ isPrivateMode: true, currentView: "history", privateNotes: privData.notes, privateFolders: privData.folders });
    };

    render();
};

document.addEventListener("DOMContentLoaded", init);
