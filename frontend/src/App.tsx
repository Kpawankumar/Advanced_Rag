import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Check,
  CircleAlert,
  Code2,
  Download,
  FileText,
  History,
  Layers3,
  Lightbulb,
  Link2,
  ListChecks,
  LoaderCircle,
  MessageCircleQuestion,
  MessagesSquare,
  PanelRightOpen,
  PanelRightClose,
  Paperclip,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { fileUrl, pagePreviewUrl, request } from "./api";
import type {
  AssistantRun,
  Citation,
  Conversation,
  Document,
  QueryResult,
  Readiness,
  Run,
  SummaryResponse,
} from "./api";
import { AnswerBody } from "./code";

const retrievalNames: Record<string, string> = {
  bm25: "Keyword search",
  dense: "Semantic search",
  hybrid: "Hybrid search",
  hybrid_rerank: "Hybrid + reranking",
  coverage: "Document overview",
  summary: "Document summary",
};

const statusLabels: Record<string, string> = {
  answered: "Answer",
  no_relevant_passage: "No relevant passage",
  unsupported_question: "Not in the document",
  generation_failed: "Answer unavailable",
  clarification_needed: "Which document?",
  insufficient_evidence: "Insufficient evidence",
};

const codingTaskNames: Record<string, string> = {
  auto: "Auto-detect",
  generate: "Generate",
  explain: "Explain",
  debug: "Debug",
  improve: "Improve",
  review: "Review",
};

type Mode = "knowledge" | "coding" | "general";
type ThreadTurn = { question: string; answer: string; documentIds: string[] };
type AssistantTurn = { question: string; answer: string };
type SummaryPanel = Pick<SummaryResponse, "content" | "coverage">;

export default function App({ authenticated = false }: { authenticated?: boolean }) {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [history, setHistory] = useState<Conversation[]>([]);
  const [earlierRuns, setEarlierRuns] = useState<Run[]>([]);
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const historyRevision = useRef(0);
  const deletedConversations = useRef(new Set<string>());
  const [question, setQuestion] = useState("");
  const [scope, setScopeState] = useState("");
  const scopeState = useRef({ id: "", revision: 0 });
  const [retrievalMode, setRetrievalMode] = useState("");
  const [result, setResult] = useState<QueryResult | null>(null);
  const [assistant, setAssistant] = useState<AssistantRun | null>(null);
  const [mode, setMode] = useState<Mode>("knowledge");
  const [task, setTask] = useState("auto");
  const [codeInput, setCodeInput] = useState("");
  const [errorInput, setErrorInput] = useState("");
  const [showAttach, setShowAttach] = useState(false);
  const [assistantThread, setAssistantThread] = useState<AssistantTurn[]>([]);
  const [pageUrl, setPageUrl] = useState("");
  const [addingUrl, setAddingUrl] = useState(false);
  const [source, setSource] = useState<Citation | null>(null);
  const sourcePanel = useRef<HTMLElement>(null);
  const [pageText, setPageText] = useState<string[]>([]);
  const [pageTextError, setPageTextError] = useState("");
  const [view, setView] = useState<"workspace" | "history">("workspace");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [connectionError, setConnectionError] = useState("");
  const [notice, setNotice] = useState("");
  const [thread, setThread] = useState<ThreadTurn[]>([]);
  const [overview, setOverview] = useState<SummaryPanel | null>(null);
  const [overviewBusy, setOverviewBusy] = useState(false);
  const [detailed, setDetailed] = useState<SummaryPanel | null>(null);
  const [showKeyPoints, setShowKeyPoints] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const questionField = useRef<HTMLTextAreaElement>(null);
  const lastSnapshot = useRef("");
  const ready = documents.filter((d) => d.status === "ready");
  const scopedDoc = ready.find((d) => d.id === scope);
  const summary = overview?.content ?? detailed?.content;
  const sourceDocument = documents.find((doc) => doc.id === source?.document_id);
  const sourceKind = sourceDocument?.kind ?? "pdf";
  const codingReady = readiness?.coding
    ? readiness.coding.reachable && readiness.coding.model_available : true;
  const currentModel = mode === "knowledge" ? readiness?.model : readiness?.coding;

  useEffect(() => {
    setPageText([]);
    setPageTextError("");
    if (!source) return;
    if (window.matchMedia("(max-width: 880px)").matches) {
      sourcePanel.current?.scrollIntoView({ block: "start" });
    }
    if (sourceKind === "pdf") return;
    let active = true;
    request<{ passages: string[] }>(`/documents/${source.document_id}/pages/${source.page}/text`)
      .then(({ passages }) => { if (active) setPageText(passages); })
      .catch((e) => { if (active) setPageTextError(e.message); });
    return () => { active = false; };
  }, [source, sourceKind]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const [docs, state] = await Promise.all([
          request<Document[]>("/documents"),
          request<Readiness>("/readiness"),
        ]);
        if (active) {
          // Update only on real changes: re-rendering identical data every three
          // seconds detaches buttons and selects mid-interaction.
          const signature = JSON.stringify([docs, state]);
          if (signature !== lastSnapshot.current) {
            lastSnapshot.current = signature;
            setDocuments(docs);
            setReadiness(state);
          }
          setConnectionError("");
        }
      } catch (e) {
        if (active) setConnectionError((e as Error).message);
      }
      if (active) timer = setTimeout(refresh, 3000);
    }
    void refresh();
    const initialRevision = historyRevision.current;
    request<Conversation[]>("/conversations")
      .then((h) => {
        if (active && historyRevision.current === initialRevision) setHistory(h);
      })
      .catch((e) => { if (active) setError(e.message); });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  function setScope(id: string) {
    if (scopeState.current.id === id) return;
    scopeState.current = { id, revision: scopeState.current.revision + 1 };
    setScopeState(id);
    setOverview(null);
    setDetailed(null);
    setShowKeyPoints(false);
    setThread([]);
    setEarlierRuns([]);
    setResult(null);
    if (mode === "coding") {
      setAssistant(null);
      setAssistantThread([]);
    }
    setSource(null);
    setError("");
    setNotice("");
    setBusy(false);
    setOverviewBusy(false);
  }

  function switchMode(next: Mode) {
    if (mode === next) {
      setView("workspace");
      return;
    }
    resetChat();
    setMode(next);
    setTask("auto");
  }

  function resetChat() {
    scopeState.current.revision += 1;
    setBusy(false);
    setOverviewBusy(false);
    setResult(null);
    setAssistant(null);
    setThread([]);
    setAssistantThread([]);
    setEarlierRuns([]);
    setShowAttach(false);
    setCodeInput("");
    setErrorInput("");
    setSource(null);
    setQuestion("");
    setError("");
    setNotice("");
    setView("workspace");
  }

  function recordRun(run: Run) {
    const id = run.conversation_id ?? run.id;
    if (deletedConversations.current.has(id)) return false;
    historyRevision.current += 1;
    setHistory((items) => [
      items.find((item) => item.id === id) ??
        { id, mode: "kind" in run ? run.kind : "knowledge", title: run.question },
      ...items.filter((item) => item.id !== id),
    ]);
    return true;
  }

  useEffect(() => {
    let active = true;
    if (!scope) return;
    request<SummaryResponse>(`/documents/${scope}/summary?kind=overview`)
      .then((row) => { if (active && row.status === "ready") setOverview(row); })
      .catch(() => {});
    return () => { active = false; };
  }, [scope, scopedDoc?.summary_status]);

  useEffect(() => {
    if (!scope || scopedDoc?.detailed_summary_status !== "ready") return;
    let active = true;
    request<SummaryResponse>(`/documents/${scope}/summary?kind=detailed`)
      .then((row) => { if (active && row.status === "ready") setDetailed(row); })
      .catch(() => {});
    return () => { active = false; };
  }, [scope, scopedDoc?.detailed_summary_status]);

  async function upload(file?: File) {
    if (!file || uploading) return;
    setError("");
    setNotice("");
    if (!/\.(pdf|docx|txt|md|csv|json)$/i.test(file.name)) {
      setError("Choose a PDF, DOCX, TXT, Markdown, CSV or JSON file.");
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const data = await request<{ document: Document; duplicate: boolean }>(
        "/documents",
        { method: "POST", body: form },
      );
      setDocuments((docs) => [
        data.document,
        ...docs.filter((d) => d.id !== data.document.id),
      ]);
      setNotice(
        data.duplicate
          ? "This exact file is already in your workspace."
          : "Upload saved. The worker will index it shortly.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }

  async function ask(
    event?: FormEvent, overrideQuestion?: string, selectedScope = scope,
    conversationId = selectedScope === scope ? result?.conversation_id : undefined,
  ) {
    event?.preventDefault();
    const asked = (overrideQuestion ?? question).trim();
    if (!asked || busy) return;
    const revision = scopeState.current.revision;
    setBusy(true);
    setError("");
    setNotice("");
    setSource(null);
    setView("workspace");
    try {
      const answer = await request<QueryResult>("/queries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: asked,
          document_ids: selectedScope ? [selectedScope] : [],
          conversation_id: conversationId,
          retrieval_mode: ["coverage", "summary"].includes(retrievalMode)
            ? readiness?.default_retrieval_mode ?? "bm25"
            : retrievalMode || readiness?.default_retrieval_mode || "bm25",
          conversation: (selectedScope === scope ? thread : []).slice(-2).map((turn) => ({
            question: turn.question,
            answer: turn.answer,
            document_ids: turn.documentIds,
          })),
        }),
      });
      if (!recordRun(answer)) return;
      if (revision !== scopeState.current.revision) return;
      if (result && answer.conversation_id && result.conversation_id === answer.conversation_id) {
        setEarlierRuns((runs) => [...runs, result]);
      }
      setResult(answer);
      if (overrideQuestion !== undefined) setQuestion(overrideQuestion);
      const answerText = answer.claims
        .map((claim) => claim.text)
        .join(" ")
        .slice(0, 600);
      setThread((t) =>
        [
          ...t,
          {
            question: asked,
            answer: answerText,
            documentIds: answer.scope?.document_ids ?? (selectedScope ? [selectedScope] : []),
          },
        ].slice(-2),
      );
    } catch (e) {
      if (revision === scopeState.current.revision) setError((e as Error).message);
    } finally {
      if (revision === scopeState.current.revision) setBusy(false);
    }
  }

  // Coding assistant and general chat share one plain-text workflow; coding
  // requests optionally retrieve knowledge-base passages for grounded answers.
  async function sendAssistant(event?: FormEvent, overrideQuestion?: string) {
    event?.preventDefault();
    const asked = (overrideQuestion ?? question).trim();
    if (!asked || busy) return;
    if (mode === "coding" && !codingReady) {
      setError(
        `The assistant model is unavailable (${readiness?.coding?.model ?? "unknown"}).`,
      );
      return;
    }
    const revision = scopeState.current.revision;
    setBusy(true);
    setError("");
    setNotice("");
    setSource(null);
    setView("workspace");
    try {
      const path = mode === "coding" ? "/coding/assist" : "/assistant/chat";
      const chat = {
        question: asked,
        conversation_id: assistant?.conversation_id,
        conversation: assistantThread.slice(-2),
      };
      const body =
        mode === "coding"
          ? {
              ...chat,
              task,
              code: codeInput,
              error: errorInput,
              document_ids: scope ? [scope] : [],
            }
          : chat;
      const run = await request<AssistantRun>(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!recordRun(run)) return;
      if (revision !== scopeState.current.revision) return;
      if (assistant && run.conversation_id && assistant.conversation_id === run.conversation_id) {
        setEarlierRuns((runs) => [...runs, assistant]);
      }
      setAssistant(run);
      if (overrideQuestion !== undefined) setQuestion(overrideQuestion);
      setAssistantThread((t) =>
        [...t, { question: asked.slice(0, 2000), answer: run.answer.slice(0, 2000) }].slice(-2),
      );
      setCodeInput("");
      setErrorInput("");
    } catch (e) {
      if (revision === scopeState.current.revision) setError((e as Error).message);
    } finally {
      if (revision === scopeState.current.revision) setBusy(false);
    }
  }

  async function addWebPage() {
    const url = pageUrl.trim();
    if (!url || addingUrl) return;
    if (!/^https?:\/\//i.test(url)) {
      setError("Enter an http(s) URL.");
      return;
    }
    setAddingUrl(true);
    setError("");
    try {
      const data = await request<{ document: Document; duplicate?: boolean }>("/urls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      setDocuments((docs) => [
        data.document,
        ...docs.filter((d) => d.id !== data.document.id),
      ]);
      setNotice(
        data.duplicate
          ? "This page is already in your workspace."
          : `Added “${data.document.name}”. It is indexed and ready.`,
      );
      setPageUrl("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAddingUrl(false);
    }
  }

  async function deleteDocument(id: string) {
    setError("");
    try {
      await request(`/documents/${id}`, { method: "DELETE" });
      setDocuments((docs) => docs.filter((d) => d.id !== id));
      if (scope === id) setScope("");
      setNotice("Document removed from the workspace and indexes.");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function generateSummary() {
    if (!scope || overviewBusy) return;
    const revision = scopeState.current.revision;
    setOverviewBusy(true);
    setError("");
    try {
      const result = await request<QueryResult>(
        `/documents/${scope}/summary`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "detailed" }),
        },
        600_000,
      );
      if (result.status === "answered" && result.summary) {
        recordRun(result);
        if (revision === scopeState.current.revision) {
          setDetailed({ content: result.summary, coverage: result.coverage ?? null });
        }
      } else if (revision === scopeState.current.revision) {
        setError(result.reason || "Summary could not be generated.");
      }
    } catch (e) {
      if (revision === scopeState.current.revision) setError((e as Error).message);
    } finally {
      if (revision === scopeState.current.revision) setOverviewBusy(false);
    }
  }

  async function openHistory(conversation: Conversation) {
    const revision = ++scopeState.current.revision;
    setBusy(false);
    setError("");
    try {
      const runs = await request<Run[]>(`/conversations/${conversation.id}`);
      if (revision !== scopeState.current.revision || deletedConversations.current.has(conversation.id)) return;
      const item = runs.at(-1);
      if (!item) return;
      resetChat();
      const assistantRuns = runs.filter((run): run is AssistantRun => "kind" in run);
      if ("kind" in item) {
        setMode(item.kind === "coding" ? "coding" : "general");
        setScope(item.document_ids?.[0] ?? "");
        setAssistant(item);
        setAssistantThread(assistantRuns.slice(-2).map((run) => ({
          question: run.question.slice(0, 2000), answer: run.answer.slice(0, 2000),
        })));
      } else {
        setMode("knowledge");
        setScope(item.scope?.document_ids[0] ?? "");
        setResult(item);
        if (!["coverage", "summary"].includes(item.retrieval_mode)) {
          setRetrievalMode(item.retrieval_mode);
        }
        setThread(runs.filter((run): run is QueryResult => !("kind" in run)).slice(-2).map((run) => ({
          question: run.question,
          answer: run.claims.map((claim) => claim.text).join(" ").slice(0, 600),
          documentIds: run.scope?.document_ids ?? [],
        })));
      }
      setEarlierRuns(runs.slice(0, -1));
      setQuestion(item.question);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function deleteChat(conversation: Conversation) {
    if (deleting || !window.confirm(`Delete “${conversation.title}” and all its messages?`)) return;
    setDeleting(conversation.id);
    setError("");
    try {
      await request(`/conversations/${conversation.id}`, { method: "DELETE" });
      deletedConversations.current.add(conversation.id);
      historyRevision.current += 1;
      setHistory((items) => items.filter((item) => item.id !== conversation.id));
      if ((result?.conversation_id ?? assistant?.conversation_id) === conversation.id) {
        resetChat();
        setView("history");
      }
      setNotice("Chat deleted.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeleting(null);
    }
  }

  const renderAssistantCard = (run: AssistantRun, isHistory = false) => (
    <section className="answer-card" aria-label={run.kind === "coding" ? "Coding answer" : "Assistant answer"}>
      <div className="answer-top">
        <span>
          {run.kind === "coding" ? <Code2 size={17} /> : <MessagesSquare size={17} />}
          {run.kind === "coding"
            ? `Code ${codingTaskNames[run.task] ?? run.task}`
            : "Assistant"}
          {run.grounded && <em className="grounded-flag"> · grounded in your documents</em>}
        </span>
        <span className="elapsed">{(run.timings.total_ms / 1000).toFixed(1)} s</span>
      </div>
      <h2>{run.question}</h2>
      <AnswerBody answer={run.answer} />
      {run.sources.length > 0 && (
        <div className="citation-row">
          {run.sources.map((source_, i) => (
            <button
              className="citation"
              key={`${source_.chunk_id}:${i}`}
              onClick={() =>
                setSource({
                  ...source_,
                  quote: source_.text,
                })
              }
            >
              <FileText size={13} />
              {source_.document_name} · p. {source_.page}
              <ArrowUpRight size={12} />
            </button>
          ))}
        </div>
      )}
      {run.grounded && run.sources.length === 0 && (
        <div className="no-answer-note">
          <p>
            No knowledge-base passage matched this request, so the answer uses
            general programming knowledge only.
          </p>
        </div>
      )}
      <p className="verification-note">
        {run.kind === "coding"
          ? "Generated code is not executed anywhere. Review and test it before use."
          : "General assistant answers are not grounded in your documents."}
      </p>
      {!isHistory && (
        <div className="run-meta">
          <span>{run.language ? run.language : "general"}</span>
          <span>Generation {(run.timings.generation_ms / 1000).toFixed(1)} s</span>
          {run.model && <span>{run.model}</span>}
        </div>
      )}
    </section>
  );

  function selectCandidate(id: string) {
    setScope(id);
    void ask(undefined, result?.question ?? question, id, result?.conversation_id);
  }

  const renderAnswerCard = (item: QueryResult, isHistory = false) => (
    <section className="answer-card" aria-label={isHistory ? "Earlier response" : "Answer"}>
      <div className="answer-top">
        <span>
          <BookOpen size={17} />
          {statusLabels[item.status] ?? item.status}
        </span>
        <span className="elapsed">
          {(item.timings.total_ms / 1000).toFixed(1)} s
        </span>
      </div>
      <h2>{item.question}</h2>
      {item.summary && (
        <div className="summary-block">
          {item.summary.document_type && (
            <p className="summary-type">{item.summary.document_type}</p>
          )}
          {item.summary.summary && <p>{item.summary.summary}</p>}
          {item.summary.key_points && (
            <ul className="key-points">
              {item.summary.key_points.map((point, i) => (
                <li key={i}>
                  {point.text}
                  {point.pages.length > 0 && (
                    <button
                      className="page-link"
                      onClick={() =>
                        setSource({
                          document_id: item.scope?.document_ids[0] ?? "",
                          document_name: item.claims[i]?.citations[0]?.document_name ?? "",
                          page: point.pages[0],
                          quote: "",
                          chunk_id: "",
                        })
                      }
                    >
                      p. {point.pages[0]} <ArrowUpRight size={11} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {item.status === "clarification_needed" && item.candidates && (
        <div className="clarify-row" role="group" aria-label="Choose a document">
          {item.candidates.map((candidate) => (
            <button key={candidate.id} onClick={() => selectCandidate(candidate.id)}>
              <FileText size={14} /> {candidate.name}
            </button>
          ))}
        </div>
      )}
      {item.claims.map((claim, i) => (
        <div className="claim" key={i}>
          {claim.kind && (
            <span className={`claim-kind ${claim.kind}`}>
              {claim.kind === "quote" ? "Quoted" : "Explanation"}
            </span>
          )}
          <p>{claim.text}</p>
          <div className="citation-row">
            {claim.citations.map((cite, j) => (
              <button
                className="citation"
                key={`${cite.chunk_id}:${j}`}
                onClick={() => setSource(cite)}
              >
                <FileText size={13} />
                {cite.document_name} · p. {cite.page}
                {cite.extraction_method === "ocr" ? " · OCR" : ""}
                <ArrowUpRight size={12} />
              </button>
            ))}
          </div>
        </div>
      ))}
      {item.status !== "answered" && item.status !== "clarification_needed" && (
        <div className="no-answer-note">
          <p>{item.reason}</p>
          {item.suggestion && <p className="suggestion">{item.suggestion}</p>}
        </div>
      )}
      {item.status === "clarification_needed" && <p>{item.reason}</p>}
      {item.coverage && item.coverage.complete === false && (
        <p className="coverage-note">
          Partial coverage: {item.coverage.pages_used} of {item.coverage.pages_total}{" "}
          indexed pages were read.
        </p>
      )}
      {!isHistory && item.status === "answered" && item.scope && (
        <p className="scope-note">
          Answered from{" "}
          {item.scope.document_ids.length <= 1
            ? scopedDoc?.name ?? "the selected document"
            : `${item.scope.document_ids.length} selected documents`}
          {item.scope.source === "single_document" && " (your only ready document)"}
          {item.scope.source === "conversation" && " (same document as your previous question)"}
          .
        </p>
      )}
      <p className="verification-note">
        {item.verification === "grounded_citation_v1"
          ? "Every claim cites passages whose quotes were verified against the indexed text. Wording support is checked with a lexical method, not full understanding; verify important answers in the original."
          : item.verification === "document_summary"
            ? "Summary statements were checked for lexical support in their sections. Verify important points in the original."
            : item.verification === "clarification"
              ? "Choose a document to continue."
              : "Quotes and source locations are checked. Claim meaning and factual correctness still require review."}
      </p>
      {item.evidence.length > 0 && (
        <details className="evidence-details">
          <summary>
            Retrieved evidence <span>{item.evidence.length} passages</span>
          </summary>
          {item.evidence.map((item_) => (
            <button
              className="evidence-item"
              key={item_.chunk_id}
              onClick={() => setSource({ ...item_, quote: item_.text })}
            >
              <strong>
                {item_.document_name} · page {item_.page}
              </strong>
              <p>{item_.text}</p>
            </button>
          ))}
        </details>
      )}
      <div className="run-meta">
        <span>
          {retrievalNames[item.retrieval_mode] || item.retrieval_mode}
        </span>
        <span>Search {item.timings.retrieval_ms.toFixed(0)} ms</span>
        <span>
          Generation {(item.timings.generation_ms / 1000).toFixed(1)} s
        </span>
      </div>
    </section>
  );

  return (
    <div className="app-shell">
      <header className="app-header">
        <a href="/" className="brand">
          <span className="brand-icon">
            <Layers3 size={18} />
          </span>
          <span className="brand-name">
            Advanced <em>Rag</em>
          </span>
        </a>
        <div className="mode-selector" role="tablist" aria-label="Assistant mode">
          <button
            role="tab"
            aria-selected={mode === "knowledge"}
            className={mode === "knowledge" ? "active" : ""}
            onClick={() => switchMode("knowledge")}
          >
            <Search size={15} /> Knowledge Assistant
          </button>
          <button
            role="tab"
            aria-selected={mode === "coding"}
            className={mode === "coding" ? "active" : ""}
            onClick={() => switchMode("coding")}
          >
            <Code2 size={15} /> Coding Assistant
          </button>
          <button
            role="tab"
            aria-selected={mode === "general"}
            className={mode === "general" ? "active" : ""}
            onClick={() => switchMode("general")}
          >
            <MessagesSquare size={15} /> General AI
          </button>
        </div>
        <div className="header-actions">
          <nav className="header-nav" aria-label="Main navigation">
            <button
              className={view === "workspace" ? "active" : ""}
              onClick={() => setView("workspace")}
            >
              <Search size={15} /> Workspace
            </button>
            <button
              className={view === "history" ? "active" : ""}
              onClick={() => setView("history")}
            >
              <History size={15} /> Chat history
            </button>
            <button
              className="documents-toggle"
              type="button"
              aria-controls="documents-sidebar"
              aria-expanded={documentsOpen && !source}
              onClick={() => {
                setSource(null);
                setDocumentsOpen(source ? true : !documentsOpen);
              }}
            >
              <PanelRightOpen size={16} /> Documents
            </button>
          </nav>
          <div
            className={`model-state ${
              currentModel?.model_available ? "online" : ""
            }`}
          >
            <span />
            {connectionError
              ? "API offline"
              : !currentModel ? "Checking model…"
                : currentModel.model_available ? "Model ready" : "Model unavailable"}
          </div>
        </div>
      </header>
      <div className={`workspace-body ${source ? "has-source" : ""}`}>
          <main>
            <div className="page-heading">
              <h1>{view === "history" ? "Chat history"
                : mode === "coding" ? "Coding Assistant"
                : mode === "general" ? "General AI" : "Knowledge Assistant"}</h1>
              <button className="new-chat" type="button" onClick={resetChat}>
                <Plus size={16} /> New chat
              </button>
            </div>
            {(error || connectionError) && (
              <div className="alert error" role="alert">
                <CircleAlert size={18} />
                <span>{error || connectionError}</span>
                <button aria-label="Dismiss error" onClick={() => setError("")}>
                  <X size={16} />
                </button>
              </div>
            )}
            {notice && (
              <div className="alert notice" role="status">
                <Check size={17} />
                <span>{notice}</span>
              </div>
            )}
            {readiness && !readiness.worker_active && (
              <div className="alert warning">
                <CircleAlert size={17} />
                <span>
                  Ingestion worker is offline. Start it to process uploaded
                  documents.
                </span>
              </div>
            )}
            {readiness?.retrieval?.enabled && !readiness.retrieval?.loaded && (
              <div className="alert warning" role="status">
                <CircleAlert size={17} />
                <span>
                  {readiness.retrieval?.error ||
                    "Preparing semantic search… Keyword search remains available."}
                </span>
              </div>
            )}
            {!!readiness?.retrieval?.documents?.failed && (
              <div className="alert warning">
                <span>
                  Some documents could not be indexed for semantic search.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    request("/retrieval/retry", { method: "POST" })
                      .then(() =>
                        setNotice("Failed semantic indexes queued for retry."),
                      )
                      .catch((e) => setError((e as Error).message));
                  }}
                >
                  Retry indexing
                </button>
              </div>
            )}
            {mode === "knowledge" && readiness?.model.reachable === false && (
              <div className="alert warning" role="status">
                <CircleAlert size={17} />
                <span>
                  Ollama is not reachable. Start it with the launcher or run{" "}
                  <code>ollama serve</code>; answers need the local model.
                </span>
              </div>
            )}
            {mode === "knowledge" && readiness?.model.reachable &&
              !readiness?.model.model_available && (
                <div className="alert warning" role="status">
                  <CircleAlert size={17} />
                  <span>
                    The configured model is not pulled yet. Run{" "}
                    <code>ollama pull {readiness.model.model}</code>.
                  </span>
                </div>
              )}

            {view === "history" ? (
              <div className="history-list">
                {history.length ? (
                  history.map((item) => (
                    <div className="history-row" key={item.id}>
                      <button className="history-open" onClick={() => void openHistory(item)}>
                        <span>
                          <strong>{item.title}</strong>
                          <small>{item.mode === "coding" ? "Coding Assistant"
                            : item.mode === "chat" ? "General AI" : "Knowledge Assistant"}</small>
                        </span>
                      </button>
                      <button
                        className="history-delete"
                        aria-label={`Delete chat ${item.title}`}
                        disabled={deleting !== null}
                        onClick={() => void deleteChat(item)}
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>
                  ))
                ) : <p className="empty-state">No saved chats.</p>}
              </div>
            ) : (
              <>
                {mode !== "knowledge" && !codingReady && (
                  <div className="alert warning" role="status">
                    <CircleAlert size={17} />
                    <span>
                      The assistant model for this mode is not reachable
                      {readiness?.coding?.model ? ` (${readiness.coding.model})` : ""}.
                      Check the provider settings or start Ollama.
                    </span>
                  </div>
                )}
                <form
                  className="question-box"
                  onSubmit={mode === "knowledge" ? ask : sendAssistant}
                >
                  <label htmlFor="question">
                    {mode === "knowledge" ? (
                      <>
                        <Search size={17} /> Ask your documents
                        {scopedDoc ? ` · ${scopedDoc.name}` : ""}
                      </>
                    ) : mode === "coding" ? (
                      <>
                        <Code2 size={17} /> Describe the coding task
                        {scope ? " · using selected documents" : ""}
                      </>
                    ) : (
                      <>
                        <MessagesSquare size={17} /> Your question
                      </>
                    )}
                  </label>
                  <textarea
                    id="question"
                    ref={questionField}
                    value={question}
                    maxLength={mode === "knowledge" ? 1200 : 4000}
                    rows={3}
                    placeholder={mode === "coding" ? "Describe a coding task…" : "Enter a question…"}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  {mode === "coding" && (
                    <>
                      <div className="task-row" role="group" aria-label="Coding task">
                        {Object.entries(codingTaskNames).map(([value, name]) => (
                          <button
                            key={value}
                            type="button"
                            className={task === value ? "active" : ""}
                            onClick={() => setTask(value)}
                          >
                            {name}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="attach-toggle"
                        onClick={() => setShowAttach((value) => !value)}
                      >
                        <Paperclip size={14} />
                        {showAttach ? "Hide code & error input" : "Attach code or an error / traceback"}
                      </button>
                      {showAttach && (
                        <div className="attach-grid">
                          <label>
                            Code
                            <textarea
                              aria-label="Code input"
                              value={codeInput}
                              maxLength={20000}
                              rows={6}
                              placeholder="Paste the code to explain, debug, improve or review…"
                              onChange={(e) => setCodeInput(e.target.value)}
                            />
                          </label>
                          <label>
                            Error message, traceback or output
                            <textarea
                              aria-label="Error or output input"
                              value={errorInput}
                              maxLength={4000}
                              rows={4}
                              placeholder="Paste the error, traceback, log or unexpected output…"
                              onChange={(e) => setErrorInput(e.target.value)}
                            />
                          </label>
                        </div>
                      )}
                    </>
                  )}
                  <div className="question-footer">
                    {mode !== "general" && (
                      <select
                        aria-label="Document scope"
                        value={scope}
                        onChange={(e) => setScope(e.target.value)}
                      >
                        <option value="">
                          {mode === "coding"
                            ? "No project documents (general coding)"
                            : "All indexed documents"}
                        </option>
                        {ready.map((doc) => (
                          <option key={doc.id} value={doc.id}>
                            {doc.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {mode === "knowledge" && (
                      <select
                        aria-label="Search method"
                        value={
                          retrievalMode ||
                          readiness?.default_retrieval_mode ||
                          "bm25"
                        }
                        onChange={(e) => setRetrievalMode(e.target.value)}
                      >
                        {Object.entries(retrievalNames)
                          .filter(([mode]) => mode !== "coverage" && mode !== "summary")
                          .map(([mode, name]) => (
                            <option
                              key={mode}
                              value={mode}
                              disabled={
                                mode !== "bm25" && !readiness?.retrieval?.enabled
                              }
                            >
                              {name}
                            </option>
                          ))}
                      </select>
                    )}
                    <button
                      className="ask-button"
                      disabled={
                        busy ||
                        question.trim().length < 3 ||
                        (mode === "knowledge" && !ready.length)
                      }
                      type="submit"
                    >
                      {busy ? (
                        <LoaderCircle className="spin" size={17} />
                      ) : (
                        <ArrowUp size={17} />
                      )}
                      <span>
                        {busy
                          ? mode === "knowledge"
                            ? "Reading evidence…"
                            : "Generating…"
                          : mode === "knowledge"
                            ? "Ask question"
                            : mode === "coding"
                              ? "Send code request"
                              : "Send message"}
                      </span>
                    </button>
                  </div>
                </form>
                {mode === "knowledge" && scopedDoc && (
                  <section className="overview-card" aria-label="Document overview">
                    <div className="overview-head">
                      <span className="overview-title">
                        <FileText size={16} /> About {scopedDoc.name}
                      </span>
                      <div className="overview-actions">
                        <button
                          onClick={() => void generateSummary()}
                          disabled={overviewBusy}
                        >
                          {overviewBusy ? (
                            <LoaderCircle className="spin" size={14} />
                          ) : (
                            <Sparkles size={14} />
                          )}
                          Summarize document
                        </button>
                        <button
                          onClick={() => setShowKeyPoints((value) => !value)}
                          disabled={!summary}
                        >
                          <ListChecks size={14} /> Show key points
                        </button>
                        <button onClick={() => questionField.current?.focus()}>
                          <MessageCircleQuestion size={14} /> Ask a question
                        </button>
                      </div>
                    </div>
                    {overviewBusy && !detailed && (
                      <p className="overview-loading">
                        Reading the document and writing an overview…
                      </p>
                    )}
                    {summary && (
                      <>
                        {summary.summary && (
                          <p className="overview-summary">{summary.summary}</p>
                        )}
                        {!!summary.topics?.length && (
                          <div className="topic-chips">
                            {summary.topics.map((topic) => (
                              <span key={topic}>{topic}</span>
                            ))}
                          </div>
                        )}
                        {showKeyPoints && !!summary.key_points?.length && (
                          <ul className="key-points">
                            {summary.key_points.map((point, i) => (
                              <li key={i}>
                                {point.text}
                                {point.pages.length > 0 && (
                                  <button
                                    className="page-link"
                                    onClick={() =>
                                      setSource({
                                        document_id: scope,
                                        document_name: scopedDoc.name,
                                        page: point.pages[0],
                                        quote: "",
                                        chunk_id: "",
                                      })
                                    }
                                  >
                                    p. {point.pages[0]} <ArrowUpRight size={11} />
                                  </button>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                        {showKeyPoints && summary.key_points?.length === 0 && (
                          <p className="overview-loading">
                            No key points survived support checking. Generate a
                            detailed summary for section notes.
                          </p>
                        )}
                        {!!summary.suggested_questions?.length && (
                          <div className="suggested-row">
                            <span className="suggested-label">
                              <Lightbulb size={14} /> Try asking
                            </span>
                            {summary.suggested_questions.map((suggestion) => (
                              <button
                                key={suggestion}
                                onClick={() => void ask(undefined, suggestion)}
                              >
                                {suggestion} <ArrowUpRight size={12} />
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                    {!summary && !overviewBusy && (
                      <p className="overview-loading">
                        No summary yet.
                      </p>
                    )}
                    {detailed?.content && (
                      <div className="detailed-block">
                        <h3>Detailed summary</h3>
                        {detailed.content.summary && detailed.content.summary !== summary?.summary && (
                          <p>{detailed.content.summary}</p>
                        )}
                        {(detailed.content.sections ?? []).map((section, i) => (
                          <div className="section-notes" key={i}>
                            <span className="section-pages">
                              {section.pages.length > 1
                                ? `pp. ${section.pages[0]}–${section.pages[section.pages.length - 1]}`
                                : `p. ${section.pages[0]}`}
                            </span>
                            <ul>
                              {section.bullets.map((bullet, j) => (
                                <li key={j}>{bullet.text}</li>
                              ))}
                              {section.bullets.length === 0 && (
                                <li className="muted">No notable facts retained.</li>
                              )}
                            </ul>
                          </div>
                        ))}
                        {detailed.coverage && detailed.coverage.complete === false && (
                          <p className="coverage-note">
                            Partial coverage: {detailed.coverage.sections_processed} of{" "}
                            {detailed.coverage.sections_total} sections processed.
                          </p>
                        )}
                      </div>
                    )}
                  </section>
                )}
                {busy && (
                  <div className="working" role="status">
                    <LoaderCircle size={22} className="spin" />
                    <div>
                      <strong>
                        {mode === "knowledge"
                          ? "Retrieving passages and preparing an answer"
                          : mode === "coding"
                            ? "Writing code and explanations"
                            : "Preparing an answer"}
                      </strong>
                      <p>
                        {mode === "knowledge"
                          ? "Local inference can take a moment. Source references will be checked."
                          : "Generated code is never executed on this machine."}
                      </p>
                    </div>
                  </div>
                )}
                {mode === "knowledge"
                  ? result && !busy && renderAnswerCard(result)
                  : assistant && !busy && renderAssistantCard(assistant)}
                {earlierRuns.length > 0 && (
                  <details className="previous-messages">
                    <summary>Earlier messages ({earlierRuns.length})</summary>
                    {earlierRuns.map((run) => (
                      <div key={run.id}>
                        {"kind" in run ? renderAssistantCard(run, true) : renderAnswerCard(run, true)}
                      </div>
                    ))}
                  </details>
                )}
                {mode === "knowledge" && !result && !busy && documents.length === 0 && (
                  <p className="empty-state">Add a document to ask your first question.</p>
                )}
              </>
            )}
          </main>
          {source ? (
            <aside ref={sourcePanel} className="source-panel" aria-label="Source viewer">
              <div className="source-header">
                <span>
                  <FileText size={17} /> Source evidence
                </span>
                <button
                  aria-label="Close source"
                  onClick={() => setSource(null)}
                >
                  <PanelRightClose size={19} />
                </button>
              </div>
              <h2>{source.document_name}</h2>
              <div className="source-location">
                <span>{sourceDocument?.kind === "url" ? "Web page" : `Page ${source.page}`}</span>
                <div className="source-links">
                  {sourceKind === "pdf" ? (
                    <>
                      <a href={fileUrl(source.document_id, source.page)} target="_blank" rel="noreferrer">
                        Open PDF <ArrowUpRight size={14} />
                      </a>
                      <a href={fileUrl(source.document_id, source.page)} download={source.document_name}>
                        Download <Download size={13} />
                      </a>
                    </>
                  ) : sourceDocument?.source_url ? (
                    <a href={sourceDocument.source_url} target="_blank" rel="noreferrer">
                      Open web page <ArrowUpRight size={14} />
                    </a>
                  ) : null}
                </div>
              </div>
              {source.quote && <blockquote>{source.quote}</blockquote>}
              {source.extraction_method === "ocr" && (
                <p className="document-warning" role="note">
                  OCR transcription. Recognition may contain errors; compare the
                  quote with the original page.
                </p>
              )}
              {sourceKind === "pdf" ? (
                <img
                  key={`${source.document_id}:${source.page}`}
                  className="page-preview"
                  alt={`Page ${source.page} of ${source.document_name}`}
                  src={pagePreviewUrl(source.document_id, source.page)}
                />
              ) : pageTextError ? (
                <p role="status">{pageTextError}</p>
              ) : (
                <div className="source-text">
                  {pageText.length ? pageText.map((passage, i) => <p key={i}>{passage}</p>)
                    : <p role="status">Loading indexed text…</p>}
                </div>
              )}
            </aside>
          ) : (
            <aside
              id="documents-sidebar"
              className={`side-rail ${documentsOpen ? "open" : ""}`}
              aria-label="Documents and tools"
            >
              <div className="section-label">
                <span>Documents</span>
                <span>{documents.length}</span>
              </div>
              <button
                className="upload-card"
                disabled={uploading}
                onClick={() => input.current?.click()}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  void upload(event.dataTransfer.files[0]);
                }}
              >
                {uploading ? (
                  <LoaderCircle className="spin" size={21} />
                ) : (
                  <Upload size={21} />
                )}
                <strong>{uploading ? "Saving document…" : "Add a document"}</strong>
                <small>PDF, DOCX, TXT, MD, CSV or JSON</small>
              </button>
              <input
                ref={input}
                type="file"
                aria-label="Upload PDF"
                accept=".pdf,.docx,.txt,.md,.csv,.json"
                hidden
                onChange={(e) => void upload(e.target.files?.[0])}
              />
              <div className="url-ingest">
                <input
                  type="url"
                  aria-label="Web page URL"
                  placeholder="Add a web page (https://…)"
                  value={pageUrl}
                  onChange={(e) => setPageUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void addWebPage();
                    }
                  }}
                />
                <button
                  aria-label="Add web page"
                  title="Fetch this page into the knowledge base"
                  disabled={addingUrl || !pageUrl.trim()}
                  onClick={() => void addWebPage()}
                >
                  {addingUrl ? (
                    <LoaderCircle className="spin" size={14} />
                  ) : (
                    <Link2 size={14} />
                  )}
                </button>
              </div>
              <div className="document-list" aria-live="polite">
                {documents.length === 0 && (
                  <p className="empty-docs">
                    No documents.
                  </p>
                )}
                {documents.map((doc) => (
                  <div className="document" key={doc.id}>
                    <FileText size={17} className="document-icon" />
                    <div className="document-content">
                      <button
                        className={`document-name ${scope === doc.id ? "active" : ""}`}
                        title={doc.source_url ?? doc.name}
                        onClick={() =>
                          doc.status === "ready"
                            ? setScope(doc.id)
                            : setSource({
                                document_id: doc.id,
                                document_name: doc.name,
                                page: 1,
                                quote: "",
                                chunk_id: "",
                              })
                        }
                      >
                        {doc.name}
                      </button>
                      <small className={`status status-${doc.status}`}>
                        {doc.status === "ready"
                          ? `${doc.kind === "url" ? "web page" : doc.kind === "text" ? "text" : `${doc.page_count} pages`} · indexed`
                          : doc.status === "processing"
                            ? "Extracting and indexing…"
                            : doc.status === "queued"
                              ? "Waiting for the worker…"
                              : "Failed"}
                      </small>
                      {doc.status === "ready" && readiness?.retrieval?.enabled && (
                        <small className="document-warning">
                          {doc.vector_status === "ready"
                            ? "Semantic index ready"
                            : doc.vector_status === "failed"
                              ? "Semantic indexing failed"
                              : "Semantic indexing…"}
                        </small>
                      )}
                      {doc.error_message && (
                        <p className="document-error">{doc.error_message}</p>
                      )}
                      {doc.status === "failed" && (
                        <button
                          type="button"
                          onClick={() => {
                            request(`/documents/${doc.id}/retry`, { method: "POST" })
                              .then(() =>
                                setNotice(
                                  "Document queued for another indexing attempt.",
                                ),
                              )
                              .catch((e) => setError((e as Error).message));
                          }}
                        >
                          Retry document
                        </button>
                      )}
                      {doc.warnings.map((w) => (
                        <p className="document-warning" key={w}>
                          {w}
                        </p>
                      ))}
                    </div>
                    <button
                      className="doc-delete"
                      aria-label={`Delete ${doc.name}`}
                      title="Remove this document and its indexes"
                      onClick={() => void deleteDocument(doc.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                    {doc.status === "ready" && (
                      <button
                        className="doc-view-button"
                        aria-label={
                          doc.source_url
                            ? `Open source page of ${doc.name}`
                            : doc.kind === "text"
                              ? `View text of ${doc.name}`
                              : `View PDF of ${doc.name}`
                        }
                        title={doc.source_url ? "Open the source page" : "View the original PDF"}
                        onClick={() =>
                          doc.source_url
                            ? window.open(doc.source_url, "_blank", "noreferrer")
                            : setSource({
                                document_id: doc.id,
                                document_name: doc.name,
                                page: 1,
                                quote: "",
                                chunk_id: "",
                              })
                        }
                      >
                        <FileText size={13} />
                      </button>
                    )}
                    {scope === doc.id ? (
                      <Check size={14} className="ready-check active" />
                    ) : doc.status === "ready" ? (
                      <Check size={14} className="ready-check" />
                    ) : doc.status === "processing" ? (
                      <LoaderCircle className="spin" size={14} />
                    ) : null}
                  </div>
                ))}
              </div>
              <div className="rail-footer">
                <span className="phase-dot" />
                <div>
                  <small>
                    {authenticated
                      ? "Private owner · local storage"
                      : "Local development · sign-in disabled"}
                  </small>
                </div>
              </div>
            </aside>
          )}
        </div>
    </div>
  );
}
