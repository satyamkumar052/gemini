import React, { useContext, useEffect, useRef, useState } from 'react';
import "./ChatWindow.css";
import Chat from "./Chat.jsx";
import { MyContext } from './MyContext.jsx';
import { ScaleLoader } from "react-spinners";
import { clientServer } from './clientServer.js';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'react-toastify';



function ChatWindow() {

    const { threadId} = useParams();

    const navigation = useNavigate();

    const [selectedImage, setSelectedImage] = useState(null);

    let [loading, setLoading] = useState(false);

    const { prompt, setPrompt, reply, setReply, currThreadId, setCurrThreadId, prevChats, setPrevChats, setNewChat, user, logout, totalTokensUsed, setTotalTokensUsed, countPrompts, setCountPrompt, allThreads, setAllThreads, getAllThreads, skipNextFetchRef, sidebarOpen, setSidebarOpen } = useContext(MyContext);

    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef(null);

    // Close dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // ── Backend wake-up status (Render free-tier cold starts) ──
    const [backendStatus, setBackendStatus] = useState('checking'); // 'checking' | 'ok' | 'error'

    useEffect(() => {
        let cancelled = false;
        const ping = async () => {
            try {
                await clientServer.get('/api/health', { timeout: 30000 });
                if (!cancelled) setBackendStatus('ok');
            } catch {
                if (!cancelled) setBackendStatus('error');
            }
        };
        ping();
        return () => { cancelled = true; };
    }, []);

    const maxPrompts = user ? 20 : 10;

    const DEFAULT_MODEL_ID = "gemini-3.1-pro-preview";

    const MODELS = [
        { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro Preview", badge: "Thinking" },
        { id: "gemini-4-argon", label: "Gemini 4 Argon", badge: "Pro" },
        { id: "gemini-4-neon", label: "Gemini 4 Neon", badge: "Fast" },
        { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", badge: "Preview", lockedForGuests: true },
        { id: "gemini-nano-banana-2.1", label: "Gemini Nano Banana 2.1", badge: "Nano", lockedForGuests: true },
    ];

    const [selectedModel, setSelectedModel] = useState(DEFAULT_MODEL_ID);
    const [isModalDropDownOpen, setIsModalDropDownOpen] = useState(false);

    const selectedModelObj = MODELS.find(m => m.id === selectedModel);

    useEffect(() => {
        if (!user && selectedModelObj?.lockedForGuests) {
            setSelectedModel(DEFAULT_MODEL_ID);
        }
    }, [user, selectedModel]);

    const handleSelectModel = (model) => {
        if (model.lockedForGuests && !user) {
            toast.info(`${model.label} is exclusively for signed-in users. Please sign in to unlock Pro models.`);
            return;
        }
        setSelectedModel(model.id);
        setIsModalDropDownOpen(false);
    };

    const GetReply = async () => {
        if(!prompt.trim() && !selectedImage) return;

        if (selectedModelObj?.lockedForGuests && !user) {
            toast.error(`${selectedModelObj.label} is only available for signed-in users. Please sign in.`);
            return;
        }

        if (countPrompts >= maxPrompts) {
            if(!user) {
                toast.error(`Guest limit reached (${maxPrompts}/${maxPrompts}). Please sign in to continue.`);
            } else {
                toast.error(`Prompt limit reached (${maxPrompts}/${maxPrompts}). Please create a new chat.`);
            }
            return;
        }

        setLoading(true);
        setNewChat(false);

        const sentPrompt = prompt.trim() || (selectedImage ? "Describe this image" : "");
        const sentImage = selectedImage;

        const isFirstChat = !threadId || prevChats.length === 0;

        // Immediately update sidebar so the user sees the new active thread highlighted
        if (isFirstChat) {
            setAllThreads(prev => [
                { threadId: currThreadId, title: sentPrompt },
                ...prev.filter(t => t.threadId !== currThreadId)
            ]);
            setCurrThreadId(currThreadId);
        }

        setPrompt("");
        setSelectedImage(null);

        try {

            const response = await clientServer.post("/api/chat", {
                message: sentPrompt,
                threadId: currThreadId,
                model: selectedModel,
                image: sentImage ? { data: sentImage.base64, mimeType: sentImage.mimeType } : null
            });

            const res = response.data;

            setReply(res.reply);
            setPrevChats(prevChats => [
                ...prevChats,
                {
                    role: "user",
                    content: sentPrompt,
                    image: sentImage ? { data: sentImage.base64, mimeType: sentImage.mimeType } : null
                },
                {
                    role: "assistent",
                    content: res.reply,
                    image: res.image || null
                }
            ]);

            if (res.prompts !== undefined) {
                setCountPrompt(res.prompts);
            } else {
                setCountPrompt(prev => prev + 1);
            }
            if (res.totalTokensUsed !== undefined) {
                setTotalTokensUsed(res.totalTokensUsed);
            }

            if(!threadId) {
                if (skipNextFetchRef) {
                    skipNextFetchRef.current = true;
                }
                navigation(`/${currThreadId}`, {replace:true});
            }

            if (user && getAllThreads) {
                getAllThreads();
            }
            
        } catch (err) {
            console.log(err);
            let errMsg = err.response?.data?.message || err.message || "Failed to get response";
            try {
                const parsed = JSON.parse(errMsg);
                if (parsed.error?.message) {
                    errMsg = parsed.error.message;
                } else if (parsed.message) {
                    errMsg = parsed.message;
                }
            } catch (e) {
                // Not JSON, keep errMsg as is
            }
            toast.error(errMsg);
        }
        setLoading(false);
    }

    const handlePaste = (e) => {
        const items = e.clipboardData?.items;
        if(!items) return;

        for(let i = 0; i < items.length; i++) {
            if(items[i].type.startsWith("image/")) {
                e.preventDefault();
                const file = items[i].getAsFile();
                const reader = new FileReader();
                
                reader.onloadend = () => {
                    setSelectedImage({
                        preview: URL.createObjectURL(file),
                        base64: reader.result.split(",")[1],
                        mimeType: file.type
                    });
                };

                reader.readAsDataURL(file);
                break;
                
            }
        }
    }

    const handleImageSelect = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        // Guard: reject files over 15 MB (base64 overhead would exceed 20 MB server limit)
        if (file.size > 15 * 1024 * 1024) {
            toast.error("Image too large (max 15 MB). Please choose a smaller file.");
            e.target.value = "";
            return;
        }

        // Inform user that GIFs are treated as a static image by Gemini
        if (file.type === "image/gif") {
            toast.info("GIFs are sent as a static image — only the first frame will be analysed.", { autoClose: 4000 });
        }

        const reader = new FileReader();
        reader.onloadend = () => {
            setSelectedImage({
                preview: URL.createObjectURL(file),
                base64: reader.result.split(",")[1],
                mimeType: file.type
            });
        };
        reader.readAsDataURL(file);
        e.target.value = "";
    };



    const handleProfileClick = () => {
        setIsOpen(!isOpen);
    }


    return (
        <div className="chatWindow">
            <div className="navbar">
                <div className="navbarLeft">
                    {/* Hamburger — mobile only */}
                    <button className="hamburgerBtn" onClick={() => setSidebarOpen(o => !o)} aria-label="Toggle sidebar">
                        <i className="fa-solid fa-bars"></i>
                    </button>
                    <span className="logoTitle"><a href="https://gemini-blue-six.vercel.app/" style={{cursor:"pointer", textDecoration:"none"}}>Gemini</a></span>
                </div>
                <div ref={dropdownRef} style={{ position: "relative" }}>
                    <div className="userIconDiv" onClick={handleProfileClick}>
                        <span className="userIcon">
                            {user ? (
                                <strong style={{ fontSize: "14px", color: "#fff" }}>{user.name?.charAt(0).toUpperCase()}</strong>
                            ) : (
                                <i className="fa-solid fa-user"></i>
                            )}
                        </span>
                    </div>

                    {isOpen && 
                        <div className='dropDown' style={{userSelect:"none"}}>
                            {user ? (
                                <>
                                    <div className='dropDownItem' style={{ borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: "6px", cursor: "default" }}>
                                        <span style={{ fontWeight: "600", color: "#fff", display: "block" }}>{user.name}</span>
                                        <small style={{ color: "#9aa0a6", fontSize: "0.75rem" }}>{user.email}</small>
                                    </div>
                                    <div className='dropDownItem'><i className="fa-solid fa-cloud-arrow-up"></i> Upgrade plan</div>
                                    <div className='dropDownItem'><i className="fa-solid fa-gear"></i> Settings</div>
                                    <div className='dropDownItem' onClick={() => { setIsOpen(false); logout(); }}>
                                        <i className="fa-solid fa-arrow-right-from-bracket"></i> Log out
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className='dropDownItem' onClick={() => { setIsOpen(false); navigation("/login"); }}>
                                        <i className="fa-solid fa-arrow-right-to-bracket"></i> Sign In
                                    </div>
                                    <div className='dropDownItem' onClick={() => { setIsOpen(false); navigation("/signup"); }}>
                                        <i className="fa-solid fa-user-plus"></i> Sign Up
                                    </div>
                                </>
                            )}
                        </div>
                    }
                </div>

            </div>

            {/* Backend wake-up banner — shown while Render cold-starts */}
            {backendStatus !== 'ok' && (
                <div className={`backendStatus${backendStatus === 'error' ? ' disconnected' : ''}`}>
                    <span className="backendStatusDot"></span>
                    {backendStatus === 'checking'
                        ? 'Waking up backend, please wait a moment…'
                        : 'Backend unreachable. Please refresh or try again later.'}
                </div>
            )}

            <Chat></Chat>

            <ScaleLoader color="white" loading={loading}></ScaleLoader>
            
            <div className="chatInput">
                {selectedImage && (
                    <div className='imagePreviewContainer'>
                        <img src={selectedImage.preview} alt="pasted" className='pastedThumbnail' />
                        <button className="removeImageBtn" onClick={() => setSelectedImage(null)}>
                            <i className='fa-solid fa-xmark'></i>
                        </button>
                    </div>
                )}
                <div className="inputBox">
                    {/* Attach Image Button */}
                        <label className="imageUploadBtn" title="Attach image">
                            <i className="fa-regular fa-image"></i>
                            <input 
                                type="file" 
                                accept="image/*" 
                                style={{ display: "none" }} 
                                onChange={handleImageSelect}
                                disabled={countPrompts >= maxPrompts || loading}
                            />
                        </label>
                        
                    <input 
                        value={prompt} 
                        onChange={(e) => setPrompt(e.target.value)} 
                        onKeyDown={(e) => e.key==="Enter" ? GetReply() : null } 
                        onPaste={handlePaste}
                        type="text" 
                        placeholder={
                            countPrompts >= maxPrompts 
                                ? (!user ? `Guest limit reached (${maxPrompts}/${maxPrompts}). Sign in to continue.` : `Limit reached (${maxPrompts}/${maxPrompts}). Start new chat.`)
                                : "Ask anything or paste image" }
                        disabled={countPrompts >= maxPrompts || loading}
                    />
                    
                    <div className="inputControls">
                        {/* Model Dropdown inside prompt box before submit */}
                        <div className="modelSelectorWrapper">
                            <button 
                                type="button"
                                onClick={() => setIsModalDropDownOpen(!isModalDropDownOpen)} 
                                className="modelSelectorBtn"
                            >
                                <span>{MODELS.find(m => m.id === selectedModel)?.label}</span>
                                <i className={`fa-solid fa-chevron-${isModalDropDownOpen ? "down" : "up"}`}></i>
                            </button>

                            {isModalDropDownOpen && (
                                <div className="modelDropdownMenu">
                                    {MODELS.map(model => {
                                        const isLocked = model.lockedForGuests && !user;
                                        return (
                                            <div 
                                                key={model.id} 
                                                className={`modelOptionItem ${selectedModel === model.id ? "active" : ""} ${isLocked ? "locked" : ""}`} 
                                                onClick={() => handleSelectModel(model)}
                                                title={isLocked ? `Sign in to unlock ${model.label}` : ""}
                                            >
                                                <div className="modelOptionInfo">
                                                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                                        <span className="modelOptionTitle">{model.label}</span>
                                                        {isLocked && <i className="fa-solid fa-lock modelLockIcon" title="Requires Sign In"></i>}
                                                    </div>
                                                    {model.badge && (
                                                        <span className={`modelOptionBadge ${model.badge === "Pro" ? "proBadge" : model.badge === "Nano" ? "nanoBadge" : ""}`}>
                                                            {model.badge} {isLocked && "• Locked"}
                                                        </span>
                                                    )}
                                                </div>
                                                {selectedModel === model.id && (
                                                    <i className="fa-solid fa-check modelCheckIcon"></i>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Submit Button */}
                        <div 
                            id='submit' 
                            onClick={GetReply}
                            style={{ 
                                opacity: (countPrompts >= maxPrompts || (!prompt.trim() && !selectedImage)) ? 0.4 : 1, 
                                cursor: (countPrompts >= maxPrompts || (!prompt.trim() && !selectedImage)) ? "not-allowed" : "pointer" 
                            }}
                        >
                            <i className="fa-solid fa-paper-plane"></i>
                        </div>
                    </div>
                </div>
                <p className="info">
                    This is Ai and can make mistakes • Prompts: {countPrompts}/{maxPrompts} {!user && "(Guest mode)"}
                </p>
                <div className='gptDiv'>
                    <p>Tokens used: {totalTokensUsed}</p>
                </div>
            </div>
        </div>
    );
}

export default ChatWindow;