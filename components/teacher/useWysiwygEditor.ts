import { useRef, useEffect, useState } from "react";
import { compressImage, sanitizeHtml } from "./examUtils";
import { renderLatexToString } from "../../utils/mathRenderer";
import { convertLlmFormattingToHtml } from "../../utils/llmTextFormatter";
import {
  isEditorActive,
  getCaretCharacterOffsetWithin,
  setCaretCharacterOffsetWithin,
} from "./caretUtils";
import { showAlertModal } from "../../stores/feedbackStore";
import { rehostExternalImagesInHtml } from "../../utils/mediaRehost";
import { isWhitelistedImageUrl } from "../../utils/mediaWhitelist";

export type WysiwygTab = "FORMAT" | "PARAGRAPH" | "INSERT" | "MATH";

export interface EditorState {
  activeTab: WysiwygTab;
  activeCmds: string[];
  isInsideTable: boolean;
  showMath: boolean;
  showTable: boolean;
  showGeometry: boolean;
  showAksara: boolean;
  showEmoji: boolean;
  showLink: boolean;
  selectedTextForLink: string;
}

const execCmd = (command: string, value: string | undefined = undefined) => {
  document.execCommand(command, false, value);
};

interface UseWysiwygEditorParams {
  value: string;
  onChange: (val: string) => void;
  showTabs: boolean;
  onChartClick?: (chartType?: "cartesian") => void;
  chartData?: any;
}

export const useWysiwygEditor = ({
  value,
  onChange,
  showTabs,
  onChartClick,
  chartData,
}: UseWysiwygEditorParams) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const savedRange = useRef<Range | null>(null);
  const savedCaretOffset = useRef<number>(-1);
  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const lastEmittedValueRef = useRef<string | null>(null);
  const isTypingRef = useRef<boolean>(false);

  const defaultTab: WysiwygTab = showTabs ? "FORMAT" : "INSERT";

  const [inlineMathNode, setInlineMathNode] = useState<HTMLElement | null>(null);
  const [inlineMathInitialLatex, setInlineMathInitialLatex] = useState<string>("");
  const [activeInlineLatex, setActiveInlineLatex] = useState<string>("");
  const [externalLatexAppend, setExternalLatexAppend] = useState<string | null>(null);
  const editingOriginalMathRef = useRef<HTMLElement | null>(null);

  const [state, setState] = useState<EditorState>({
    activeTab: defaultTab,
    activeCmds: [],
    isInsideTable: false,
    showMath: false,
    showTable: false,
    showGeometry: false,
    showAksara: false,
    showEmoji: false,
    showLink: false,
    selectedTextForLink: "",
  });

  const setEditorSubState = (
    updater:
      | Partial<EditorState>
      | ((prev: EditorState) => Partial<EditorState>),
  ) => {
    setState((prev) =>
      typeof updater === "function"
        ? { ...prev, ...updater(prev) }
        : { ...prev, ...updater },
    );
  };

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const handleInput = () => {
    if (editorRef.current) {
      isTypingRef.current = true;
      const clone = editorRef.current.cloneNode(true) as HTMLElement;

      // Strip temporary inline math editing hosts
      const hosts = clone.querySelectorAll('[data-inline-math-host="true"]');
      hosts.forEach((h) => h.remove());
      const hiddenOriginals = clone.querySelectorAll<HTMLElement>(
        '.math-visual[style*="display: none"]',
      );
      hiddenOriginals.forEach((el) => {
        el.style.display = "inline-block";
      });

      const chartNodes = clone.querySelectorAll('[data-chart="true"]');
      chartNodes.forEach((node) => {
        node.innerHTML = `<span class="chart-placeholder-text">📊 Diagram (Klik untuk mengedit)</span>`;
      });
      const audioNodes = clone.querySelectorAll('[data-audio="true"]');
      audioNodes.forEach((node) => {
        const p = document.createElement("p");
        p.textContent = "[AUDIO_STIMULUS]";
        node.parentNode?.replaceChild(p, node);
      });
      const scene3dNodes = clone.querySelectorAll('[data-scene3d="true"]');
      scene3dNodes.forEach((node, idx) => {
        if (idx === 0) {
          const p = document.createElement("p");
          p.textContent = "[STIMULUS]";
          node.parentNode?.replaceChild(p, node);
        } else {
          node.remove();
        }
      });
      clone.querySelectorAll('.ai-svg-wrapper[data-ai-svg="true"]').forEach((wrapper) => {
        const svg = wrapper.querySelector("svg");
        if (svg) {
          wrapper.parentNode?.replaceChild(svg, wrapper);
        } else {
          wrapper.remove();
        }
      });
      const html = clone.innerHTML;
      const sanitized = sanitizeHtml(html);
      lastEmittedValueRef.current = sanitized;

      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        isTypingRef.current = false;
        lastEmittedValueRef.current = sanitized;
        onChange(sanitized);
      }, 700);

      saveSelection();
      checkActiveFormats();
    }
  };

  const handleBlur = () => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    isTypingRef.current = false;
    if (editorRef.current) {
      const clone = editorRef.current.cloneNode(true) as HTMLElement;

      // Strip temporary inline math editing hosts
      const hosts = clone.querySelectorAll('[data-inline-math-host="true"]');
      hosts.forEach((h) => h.remove());
      const hiddenOriginals = clone.querySelectorAll<HTMLElement>(
        '.math-visual[style*="display: none"]',
      );
      hiddenOriginals.forEach((el) => {
        el.style.display = "inline-block";
      });

      const chartNodes = clone.querySelectorAll('[data-chart="true"]');
      chartNodes.forEach((node) => {
        node.innerHTML = `<span class="chart-placeholder-text">📊 Diagram (Klik untuk mengedit)</span>`;
      });
      const audioNodesOnBlur = clone.querySelectorAll('[data-audio="true"]');
      audioNodesOnBlur.forEach((node) => {
        const p = document.createElement("p");
        p.textContent = "[AUDIO_STIMULUS]";
        node.parentNode?.replaceChild(p, node);
      });
      const scene3dNodesOnBlur = clone.querySelectorAll('[data-scene3d="true"]');
      scene3dNodesOnBlur.forEach((node, idx) => {
        if (idx === 0) {
          const p = document.createElement("p");
          p.textContent = "[STIMULUS]";
          node.parentNode?.replaceChild(p, node);
        } else {
          node.remove();
        }
      });
      clone.querySelectorAll('.ai-svg-wrapper[data-ai-svg="true"]').forEach((wrapper) => {
        const svg = wrapper.querySelector("svg");
        if (svg) {
          wrapper.parentNode?.replaceChild(svg, wrapper);
        } else {
          wrapper.remove();
        }
      });
      const html = clone.innerHTML;
      const sanitized = sanitizeHtml(html);
      if (sanitized !== lastEmittedValueRef.current) {
        lastEmittedValueRef.current = sanitized;
        onChange(sanitized);
      }
    }
    saveSelection();
  };

  const saveSelection = () => {
    const sel = window.getSelection();
    if (
      sel &&
      sel.rangeCount > 0 &&
      editorRef.current?.contains(sel.anchorNode)
    ) {
      savedRange.current = sel.getRangeAt(0).cloneRange();
      savedCaretOffset.current = getCaretCharacterOffsetWithin(editorRef.current);
    }
  };

  const restoreSelection = () => {
    if (editorRef.current) editorRef.current.focus();
    const sel = window.getSelection();
    if (
      sel &&
      savedRange.current &&
      editorRef.current?.contains(savedRange.current.startContainer)
    ) {
      try {
        sel.removeAllRanges();
        sel.addRange(savedRange.current);
        return;
      } catch {
        // Fallback to offset
      }
    }
    if (editorRef.current && savedCaretOffset.current >= 0) {
      setCaretCharacterOffsetWithin(editorRef.current, savedCaretOffset.current);
    } else if (editorRef.current && sel) {
      const range = document.createRange();
      range.selectNodeContents(editorRef.current);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  };

  const checkActiveFormats = () => {
    saveSelection();
    const cmds = [
      "bold",
      "italic",
      "underline",
      "strikethrough",
      "subscript",
      "superscript",
      "justifyLeft",
      "justifyCenter",
      "justifyRight",
      "justifyFull",
      "insertUnorderedList",
      "insertOrderedList",
    ];
    const active = cmds.filter((cmd) => document.queryCommandState(cmd));

    let inTable = false;
    let inVerticalIndent = false;
    const selection = window.getSelection();
    if (
      selection &&
      selection.rangeCount > 0 &&
      editorRef.current?.contains(selection.anchorNode)
    ) {
      let node = selection.anchorNode;
      while (node && node !== editorRef.current) {
        if (
          node.nodeName === "TABLE" ||
          node.nodeName === "TD" ||
          node.nodeName === "TH"
        ) {
          inTable = true;
        }
        if (
          node instanceof HTMLElement &&
          (node.classList.contains("callout-indent-quote") ||
            node.tagName === "BLOCKQUOTE")
        ) {
          inVerticalIndent = true;
        }
        node = node.parentNode;
      }
    }

    if (inVerticalIndent) {
      active.push("verticalIndent");
    }

    setEditorSubState({
      activeCmds: active,
      isInsideTable: inTable,
    });
  };

  const handleEditorClick = (e: React.MouseEvent) => {
    checkActiveFormats();
    const target = e.target as HTMLElement;
    if (target.closest(".chart-placeholder") && onChartClick) {
      onChartClick();
    }

    // Do not intercept if click is inside the active inline math chip
    if (target.closest(".math-inline-edit-host")) {
      return;
    }

    const mathEl = target.closest(".math-visual") as HTMLElement | null;
    if (mathEl && editorRef.current?.contains(mathEl)) {
      startInlineMathAtElement(mathEl);
    }
  };

  const runCmd = (cmd: string, val?: string) => {
    if (document.activeElement !== editorRef.current) {
      restoreSelection();
    }
    if (editorRef.current) editorRef.current.focus();

    if (cmd === "superscript") {
      if (document.queryCommandState("subscript")) execCmd("subscript");
      execCmd("superscript");
    } else if (cmd === "subscript") {
      if (document.queryCommandState("superscript")) execCmd("superscript");
      execCmd("subscript");
    } else {
      execCmd(cmd, val);
    }
    checkActiveFormats();
  };

  const insertTable = (rows: number, cols: number) => {
    let html =
      '<div class="overflow-x-auto custom-scrollbar"><table><thead><tr>';
    for (let c = 0; c < cols; c++) html += `<th>H${c + 1}</th>`;
    html += "</tr></thead><tbody>";
    for (let r = 0; r < rows; r++) {
      html += "<tr>";
      for (let c = 0; c < cols; c++) html += `<td>Data</td>`;
      html += "</tr>";
    }
    html += "</tbody></table></div><p><br/></p>";
    runCmd("insertHTML", html);
    handleInput();
  };

  const deleteCurrentTable = () => {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      let node = selection.anchorNode;
      while (node && node !== editorRef.current) {
        if (node.nodeName === "TABLE") {
          node.parentNode?.removeChild(node);
          handleInput();
          setEditorSubState({ isInsideTable: false });
          return;
        }
        node = node.parentNode;
      }
    }
  };

  const startInlineMathAtCursor = (initialLatex = "") => {
    if (inlineMathNode) {
      commitInlineMath(inlineMathInitialLatex);
    }

    if (document.activeElement !== editorRef.current) {
      restoreSelection();
    }
    if (editorRef.current) editorRef.current.focus();

    const sel = window.getSelection();
    let range: Range | null = null;
    if (
      sel &&
      sel.rangeCount > 0 &&
      editorRef.current &&
      editorRef.current.contains(sel.anchorNode)
    ) {
      range = sel.getRangeAt(0);
    }

    const host = document.createElement("span");
    host.className = "math-inline-edit-host";
    host.contentEditable = "false";
    host.style.display = "inline-block";
    host.style.verticalAlign = "middle";
    host.style.margin = "2px 4px";
    host.setAttribute("data-inline-math-host", "true");

    if (range) {
      range.deleteContents();
      const zws1 = document.createTextNode("\u200B");
      const zws2 = document.createTextNode("\u200B");
      const frag = document.createDocumentFragment();
      frag.appendChild(zws1);
      frag.appendChild(host);
      frag.appendChild(zws2);
      range.insertNode(frag);
    } else if (editorRef.current) {
      const zws1 = document.createTextNode("\u200B");
      const zws2 = document.createTextNode("\u200B");
      editorRef.current.appendChild(zws1);
      editorRef.current.appendChild(host);
      editorRef.current.appendChild(zws2);
    }

    editingOriginalMathRef.current = null;
    setInlineMathNode(host);
    setInlineMathInitialLatex(initialLatex);
    setActiveInlineLatex(initialLatex || "");
    setEditorSubState({ activeTab: "MATH" });
  };

  const startInlineMathAtElement = (mathEl: HTMLElement) => {
    if (!editorRef.current?.contains(mathEl)) return;
    if (inlineMathNode) {
      commitInlineMath(inlineMathInitialLatex);
    }

    const latex = mathEl.getAttribute("data-latex") || "";
    const host = document.createElement("span");
    host.className = "math-inline-edit-host";
    host.contentEditable = "false";
    host.style.display = "inline-block";
    host.style.verticalAlign = "middle";
    host.style.margin = "2px 4px";
    host.setAttribute("data-inline-math-host", "true");

    mathEl.parentNode?.insertBefore(host, mathEl);
    mathEl.style.display = "none";
    editingOriginalMathRef.current = mathEl;

    setInlineMathNode(host);
    setInlineMathInitialLatex(latex);
    setActiveInlineLatex(latex || "");
    setEditorSubState({ activeTab: "MATH" });
  };

  const commitInlineMath = (latex: string) => {
    if (!inlineMathNode) return;
    const trimmed = latex.trim();
    if (trimmed) {
      const html = renderLatexToString(trimmed, false);
      const span = document.createElement("span");
      span.className = "math-visual";
      span.style.display = "inline-block";
      span.style.verticalAlign = "baseline";
      span.contentEditable = "false";
      span.setAttribute("data-latex", trimmed);
      span.innerHTML = html;

      inlineMathNode.parentNode?.replaceChild(span, inlineMathNode);
      if (editingOriginalMathRef.current) {
        editingOriginalMathRef.current.remove();
        editingOriginalMathRef.current = null;
      }

      const sel = window.getSelection();
      if (sel) {
        const nextRange = document.createRange();
        if (span.nextSibling) {
          nextRange.setStart(span.nextSibling, 0);
          nextRange.setEnd(span.nextSibling, 0);
        } else {
          nextRange.setStartAfter(span);
          nextRange.setEndAfter(span);
        }
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }
    } else {
      if (editingOriginalMathRef.current) {
        editingOriginalMathRef.current.remove();
        editingOriginalMathRef.current = null;
      }
      inlineMathNode.remove();
    }

    setInlineMathNode(null);
    setInlineMathInitialLatex("");
    setActiveInlineLatex("");
    setExternalLatexAppend(null);
    handleInput();
  };

  const cancelInlineMath = () => {
    if (editingOriginalMathRef.current) {
      editingOriginalMathRef.current.style.display = "inline-block";
      editingOriginalMathRef.current = null;
    }
    if (inlineMathNode) {
      inlineMathNode.remove();
    }
    setInlineMathNode(null);
    setInlineMathInitialLatex("");
    setActiveInlineLatex("");
    setExternalLatexAppend(null);
    handleInput();
  };

  const insertMath = (latex: string) => {
    if (inlineMathNode) {
      setExternalLatexAppend(latex);
    } else {
      startInlineMathAtCursor(latex);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const items = e.clipboardData.items;
    let imagePasted = false;

    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf("image") !== -1) {
        const file = items[i].getAsFile();
        if (file) {
          imagePasted = true;
          if (document.activeElement !== editorRef.current) {
            editorRef.current?.focus();
            restoreSelection();
          }
          const reader = new FileReader();
          reader.onload = async (ev) => {
            const rawDataUrl = ev.target?.result as string;
            try {
              const dataUrl = await compressImage(rawDataUrl, 0.7);
              const imgTag = `<p style="text-align: center; margin: 8px auto;"><img src="${dataUrl}" alt="Gambar Soal" style="max-width: 280px; max-height: 220px; width: auto; height: auto; object-fit: contain; border-radius: 8px; border: 1px solid #e2e8f0; display: inline-block; cursor: zoom-in;" /></p>&nbsp;`;
              document.execCommand("insertHTML", false, imgTag);
              handleInput();
            } catch (error) {
              console.error("Image compression failed", error);
            }
          };
          reader.readAsDataURL(file);
        }
      }
    }

    if (imagePasted) return;

    const text = e.clipboardData.getData("text/plain");
    const html = e.clipboardData.getData("text/html");

    const hasExternalImagesInHtml = (() => {
      if (!html || !/<img\b/i.test(html) || typeof DOMParser === "undefined") {
        return false;
      }
      const doc = new DOMParser().parseFromString(html, "text/html");
      const imgs = Array.from(doc.querySelectorAll("img"));
      return imgs.some((img) => {
        const src = (img.getAttribute("src") || "").trim();
        return src.length > 0 && !isWhitelistedImageUrl(src);
      });
    })();

    if (hasExternalImagesInHtml && html) {
      saveSelection();
      void (async () => {
        const rehosted = await rehostExternalImagesInHtml(html, {
          allowDataUrlFallback: true,
        });
        restoreSelection();
        const cleaned = convertLlmFormattingToHtml(sanitizeHtml(rehosted.html));
        if (cleaned) {
          document.execCommand("insertHTML", false, cleaned);
          handleInput();
        }
        if (rehosted.rejectedUrls.length > 0) {
          void showAlertModal({
            title: "Gambar Eksternal Diblokir",
            message: `${rehosted.rejectedUrls.length} gambar dari tautan eksternal di luar whitelist CDN gagal disimpan ke CDN resmi dan telah ditolak demi keamanan. Silakan unggah berkas gambar secara langsung melalui tombol Sisipkan Gambar.`,
            tone: "warning",
          });
        }
      })();
      return;
    }

    let content = "";
    if (html && (html.includes("<table") || html.includes("<ul") || html.includes("<ol") || html.includes("<blockquote") || html.includes("<img"))) {
      // Rich HTML content containing structured blocks: sanitize and convert any embedded LLM markers
      content = convertLlmFormattingToHtml(sanitizeHtml(html));
    } else if (text) {
      // Plain text (common from LLM chat codeblocks or responses): convert markers and preserve line breaks
      content = convertLlmFormattingToHtml(text, { convertNewlines: true });
    } else if (html) {
      content = convertLlmFormattingToHtml(sanitizeHtml(html));
    }

    if (content) {
      document.execCommand("insertHTML", false, content);
      handleInput();
    }
  };

  const handleImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const reader = new FileReader();
      reader.onload = async (ev) => {
        const rawDataUrl = ev.target?.result as string;
        try {
          const dataUrl = await compressImage(rawDataUrl, 0.7);
          const imgTag = `<p style="text-align: center; margin: 8px auto;"><img src="${dataUrl}" alt="Gambar Soal" style="max-width: 280px; max-height: 220px; width: auto; height: auto; object-fit: contain; border-radius: 8px; border: 1px solid #e2e8f0; display: inline-block; cursor: zoom-in;" /></p>&nbsp;`;
          runCmd("insertHTML", imgTag);
          handleInput();
        } catch (error) {
          console.error("Image compression failed", error);
        }
      };
      reader.readAsDataURL(file);
    }
    e.target.value = "";
  };

  const handleAudioFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (file.size > 1 * 1024 * 1024) {
        void showAlertModal({
          title: "File Audio Terlalu Besar",
          message: "Ukuran file audio terlalu besar (Maksimal 1MB).",
          tone: "warning",
        });
        return;
      }
      const reader = new FileReader();
      reader.onload = (ev) => {
        const result = ev.target?.result as string;
        const audioTag = `<br/><audio controls src="${result}" style="max-width: 100%; display: block; margin: 8px 0;"></audio><br/>`;
        runCmd("insertHTML", audioTag);
        handleInput();
      };
      reader.readAsDataURL(file);
    }
    e.target.value = "";
  };

  const openLinkModal = () => {
    saveSelection();
    const sel = window.getSelection();
    const text = sel ? sel.toString().trim() : "";
    setEditorSubState({ showLink: true, selectedTextForLink: text });
  };

  const toggleVerticalIndentQuote = () => {
    restoreSelection();
    if (!editorRef.current) return;

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !editorRef.current.contains(sel.anchorNode)) {
      return;
    }

    // Check if caret is already inside a callout-indent-quote blockquote
    let existingBlock: HTMLElement | null = null;
    let node: Node | null = sel.anchorNode;
    while (node && node !== editorRef.current) {
      if (
        node instanceof HTMLElement &&
        (node.classList.contains("callout-indent-quote") ||
          node.tagName === "BLOCKQUOTE")
      ) {
        existingBlock = node;
        break;
      }
      node = node.parentNode;
    }

    if (existingBlock) {
      // Unwrap blockquote
      const parent = existingBlock.parentNode;
      if (parent) {
        while (existingBlock.firstChild) {
          parent.insertBefore(existingBlock.firstChild, existingBlock);
        }
        parent.removeChild(existingBlock);
        handleInput();
        checkActiveFormats();
      }
      return;
    }

    // Wrap selection or insert new blockquote
    const range = sel.getRangeAt(0);
    const selectedContent = range.cloneContents();
    const hasText = (selectedContent.textContent || "").trim().length > 0;

    const block = document.createElement("blockquote");
    block.className = "callout-indent-quote";

    if (hasText) {
      block.appendChild(selectedContent);
      range.deleteContents();
      range.insertNode(block);
    } else {
      block.innerHTML = "<p>Ketik teks kutipan / stimulus dengan garis indent di sini...</p>";
      range.insertNode(block);
    }

    range.selectNodeContents(block);
    sel.removeAllRanges();
    sel.addRange(range);

    handleInput();
    checkActiveFormats();
  };

  const insertLink = (url: string, linkText?: string, customHtml?: string) => {
    restoreSelection();
    if (editorRef.current) {
      if (customHtml) {
        document.execCommand("insertHTML", false, customHtml);
      } else {
        const sel = window.getSelection();
        const hasSelection =
          sel &&
          sel.rangeCount > 0 &&
          !sel.isCollapsed &&
          editorRef.current.contains(sel.anchorNode);

        if (hasSelection) {
          document.execCommand("createLink", false, url);
          const links = editorRef.current.querySelectorAll(`a[href="${url}"]`);
          links.forEach((a) => {
            a.setAttribute("target", "_blank");
            a.setAttribute("rel", "noopener noreferrer");
            (a as HTMLElement).classList.add("text-indigo-600", "underline");
          });
        } else {
          const title = linkText || url;
          const linkHtml = `<a href="${url}" target="_blank" rel="noopener noreferrer" class="text-indigo-600 underline font-medium">${title}</a>&nbsp;`;
          document.execCommand("insertHTML", false, linkHtml);
        }
      }
      saveSelection();
      handleInput();
    }
  };

  return {
    editorRef,
    fileInputRef,
    audioInputRef,
    state,
    setEditorSubState,
    handleInput,
    handleBlur,
    checkActiveFormats,
    handleEditorClick,
    runCmd,
    insertTable,
    deleteCurrentTable,
    toggleVerticalIndentQuote,
    insertMath,
    inlineMathNode,
    inlineMathInitialLatex,
    externalLatexAppend,
    setExternalLatexAppend,
    startInlineMathAtCursor,
    commitInlineMath,
    cancelInlineMath,
    activeInlineLatex,
    setActiveInlineLatex,
    openLinkModal,
    insertLink,
    handlePaste,
    handleImageFileChange,
    handleAudioFileChange,
    restoreSelection,
    lastEmittedValueRef,
    isTypingRef,
    debounceRef,
  };
};
