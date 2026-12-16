import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  BookOpen,
  Check,
  CircleAlert,
  CircleCheck,
  Download,
  Plus,
  RotateCcw,
  Target,
  Trash2,
  Upload,
} from "lucide-react";
import {
  deleteReadingFile,
  loadReadingFile,
  saveReadingFile,
} from "./readingFiles";
import {
  deleteLearningAttachment,
  downloadLearningAttachment,
  LEARNING_ATTACHMENT_ACCEPT,
  MAX_LEARNING_ATTACHMENT_SIZE,
  uploadLearningAttachments,
  validateLearningAttachment,
  type LearningAttachment,
  type LearningAttachmentScope,
} from "./ideaAttachments";
import "./learning.css";

export type LearningGoal = {
  id: string;
  title: string;
  description: string;
  target: number;
  progress: number;
  unit: string;
  dueDate: string;
};

export type Rulebook = {
  before: string[];
  during: string[];
  after: string[];
};

export type RiskGuardrails = {
  dailyLossLimitPercent: number;
  maxTradesPerDay: number;
  reminder: string;
};

export type ReadingBook = {
  id: string;
  title: string;
  author: string;
  status: "Planned" | "Reading" | "Finished";
  currentPage: number;
  totalPages: number;
  fileName?: string;
  fileSize?: number;
};

export type MarketIdea = {
  id: string;
  title: string;
  market: string;
  thesis: string;
  confirmation: string;
  invalidation: string;
  status: "Exploring" | "Watching" | "Invalidated" | "Archived";
  createdAt: string;
  attachments?: LearningAttachment[];
};

export type MistakeType =
  | "FOMO"
  | "Revenge trading"
  | "Moved a planned stop"
  | "Oversized risk"
  | "Ignored my rules"
  | "Other";

export type MistakeLog = {
  id: string;
  date: string;
  type: MistakeType;
  whatHappened: string;
  trigger: string;
  betterResponse: string;
  reminderDate: string;
  reviewed: boolean;
  attachments?: LearningAttachment[];
};

export type LearningCenterData = {
  goals: LearningGoal[];
  rules: Rulebook;
  risk: RiskGuardrails;
  books: ReadingBook[];
  ideas: MarketIdea[];
  mistakes: MistakeLog[];
};

const createId = () => crypto.randomUUID();
const localDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const cash = (value: number, currency: string) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value);

function formatAttachmentSize(size: number) {
  return size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function AttachmentPicker({
  files,
  onChange,
}: {
  files: File[];
  onChange: (files: File[]) => void;
}) {
  const [error, setError] = useState("");

  function addFiles(incoming: File[]) {
    const accepted: File[] = [];
    const rejected: string[] = [];
    for (const file of incoming) {
      const validationError = validateLearningAttachment(file);
      if (validationError) rejected.push(`${file.name}: ${validationError}`);
      else accepted.push(file);
    }
    if (accepted.length > 0) onChange([...files, ...accepted]);
    setError(rejected.join(" "));
  }

  function pasteFile(event: ReactClipboardEvent<HTMLDivElement>) {
    const pastedFiles = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
    if (pastedFiles.length === 0) return;
    event.preventDefault();
    addFiles(pastedFiles);
  }

  function selectFiles(event: ChangeEvent<HTMLInputElement>) {
    addFiles(Array.from(event.currentTarget.files ?? []));
    event.currentTarget.value = "";
  }

  return (
    <div className="learning-attachment-picker">
      <div
        className="learning-attachment-paste"
        role="group"
        aria-label="Paste a chart screenshot"
        tabIndex={0}
        onPaste={pasteFile}
      >
        <strong>Paste a chart screenshot</strong>
        <span>Click here, then press Ctrl+V or Command+V.</span>
      </div>
      <label className="learning-file-picker">
        <Upload size={15} /> Choose images or PDFs
        <input
          type="file"
          accept={LEARNING_ATTACHMENT_ACCEPT}
          multiple
          onChange={selectFiles}
        />
      </label>
      {files.length > 0 && (
        <ul className="learning-attachment-pending">
          {files.map((file, index) => (
            <li key={`${file.name}-${file.lastModified}-${index}`}>
              <span>{file.name} · {formatAttachmentSize(file.size)}</span>
              <button
                className="icon-btn"
                type="button"
                title={`Remove ${file.name}`}
                aria-label={`Remove ${file.name}`}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <small className="learning-muted">
        PNG, JPEG, WebP, or PDF · Up to {MAX_LEARNING_ATTACHMENT_SIZE / (1024 * 1024)} MB per file · Sign in to sync
      </small>
      {error && <p className="learning-attachment-error" role="alert">{error}</p>}
    </div>
  );
}

function AttachmentPreview({
  attachment,
  onRemove,
}: {
  attachment: LearningAttachment;
  onRemove: () => void;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    void downloadLearningAttachment(attachment.storagePath)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (active) setUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch((downloadError: unknown) => {
        if (active) setError(`Could not load ${attachment.name}: ${String(downloadError)}`);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.name, attachment.storagePath]);

  async function remove() {
    setRemoving(true);
    setError("");
    try {
      await deleteLearningAttachment(attachment.storagePath);
      onRemove();
    } catch (removeError) {
      setError(`Could not delete ${attachment.name}: ${String(removeError)}`);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="learning-attachment-item">
      {attachment.mimeType.startsWith("image/") && url && (
        <a
          className="learning-attachment-preview"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${attachment.name}`}
        >
          <img src={url} alt={attachment.name} />
        </a>
      )}
      <div className="learning-attachment-details">
        <strong>{attachment.name}</strong>
        <small>{formatAttachmentSize(attachment.size)}</small>
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer">
            Open file
          </a>
        )}
        {error && <small className="learning-attachment-error">{error}</small>}
      </div>
      <button
        className="icon-btn"
        type="button"
        title={`Delete ${attachment.name}`}
        aria-label={`Delete ${attachment.name}`}
        disabled={removing}
        onClick={() => void remove()}
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}

function AttachmentManager({
  scope,
  recordId,
  attachments,
  onChange,
}: {
  scope: LearningAttachmentScope;
  recordId: string;
  attachments: LearningAttachment[];
  onChange: (attachments: LearningAttachment[]) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  async function upload() {
    setUploading(true);
    setError("");
    try {
      const uploaded = await uploadLearningAttachments(scope, recordId, files);
      onChange([...attachments, ...uploaded]);
      setFiles([]);
    } catch (uploadError) {
      setError(`Could not upload files: ${String(uploadError)}`);
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="learning-attachment-manager" aria-label="Charts and files">
      <strong>Charts &amp; files</strong>
      <AttachmentPicker files={files} onChange={setFiles} />
      {files.length > 0 && (
        <button
          className="secondary"
          type="button"
          disabled={uploading}
          onClick={() => void upload()}
        >
          <Upload size={14} /> {uploading ? "Uploading…" : "Upload to my journal"}
        </button>
      )}
      {error && <p className="learning-attachment-error" role="alert">{error}</p>}
      {attachments.map((attachment) => (
        <AttachmentPreview
          key={attachment.id}
          attachment={attachment}
          onRemove={() =>
            onChange(attachments.filter((item) => item.id !== attachment.id))
          }
        />
      ))}
    </section>
  );
}

function Intro({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="learning-intro card">
      <span>{icon}</span>
      <div>
        <h2>{title}</h2>
        <p>{children}</p>
      </div>
    </div>
  );
}

export function GoalsView({
  goals,
  onChange,
}: {
  goals: LearningGoal[];
  onChange: (goals: LearningGoal[]) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [target, setTarget] = useState("10");
  const [unit, setUnit] = useState("sessions");
  const [dueDate, setDueDate] = useState("");

  function addGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const targetValue = Number(target);
    if (!title.trim() || !Number.isFinite(targetValue) || targetValue <= 0) return;
    onChange([
      ...goals,
      {
        id: createId(),
        title: title.trim(),
        description: description.trim(),
        target: targetValue,
        progress: 0,
        unit: unit.trim(),
        dueDate,
      },
    ]);
    setTitle("");
    setDescription("");
    setDueDate("");
  }

  function updateGoal(id: string, patch: Partial<LearningGoal>) {
    onChange(goals.map((goal) => (goal.id === id ? { ...goal, ...patch } : goal)));
  }

  const completed = goals.filter((goal) => goal.progress >= goal.target).length;

  return (
    <div className="page-content learning-page">
      <Intro icon={<Target size={19} />} title="Goals & progress">
        Pick a meaningful target, check in as you work, and keep the next step
        visible. Progress is yours to update; no trade outcome is promised.
      </Intro>
      <section className="learning-summary">
        <div className="card">
          <strong>{goals.length}</strong>
          <span>Active goals</span>
        </div>
        <div className="card">
          <strong>{completed}</strong>
          <span>Goals reached</span>
        </div>
        <div className="card">
          <strong>{goals.length ? Math.round((completed / goals.length) * 100) : 0}%</strong>
          <span>Completion</span>
        </div>
      </section>
      <form className="card learning-form" onSubmit={addGoal}>
        <div className="learning-form-heading">
          <h2>Start with one clear goal</h2>
          <p>Make it specific and choose a progress measure you can update.</p>
        </div>
        <label>
          Goal
          <input
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Example: Follow my written plan for 20 trades"
          />
        </label>
        <label>
          Why it matters
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Optional reminder"
          />
        </label>
        <div className="learning-form-row">
          <label>
            Target
            <input
              type="number"
              min="1"
              step="1"
              required
              value={target}
              onChange={(event) => setTarget(event.target.value)}
            />
          </label>
          <label>
            Measured in
            <input value={unit} onChange={(event) => setUnit(event.target.value)} />
          </label>
          <label>
            Review by
            <input
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </label>
        </div>
        <button className="primary learning-submit" type="submit">
          <Plus size={16} /> Add goal
        </button>
      </form>
      {goals.length === 0 ? (
        <div className="card learning-empty">
          <Target size={22} />
          <strong>Your first goal starts here</strong>
          <p>After adding one, update its progress whenever you complete a step.</p>
        </div>
      ) : (
        <section className="learning-goal-list" aria-label="Your goals">
          {goals.map((goal) => {
            const percent = Math.min(100, Math.round((goal.progress / goal.target) * 100));
            const reached = goal.progress >= goal.target;
            return (
              <article className="card learning-goal" key={goal.id}>
                <div className="learning-card-heading">
                  <div>
                    <span className={reached ? "learning-status done" : "learning-status"}>
                      {reached ? <CircleCheck size={14} /> : <Target size={14} />}
                      {reached ? "Reached" : "In progress"}
                    </span>
                    <h3>{goal.title}</h3>
                    {goal.description && <p>{goal.description}</p>}
                  </div>
                  <button
                    className="icon-btn"
                    type="button"
                    title="Delete goal"
                    aria-label={`Delete ${goal.title}`}
                    onClick={() => onChange(goals.filter((item) => item.id !== goal.id))}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <div className="learning-progress-meta">
                  <span>{goal.progress} / {goal.target} {goal.unit}</span>
                  <strong>{percent}%</strong>
                </div>
                <div
                  className="learning-progress"
                  role="progressbar"
                  aria-label={`${goal.title} progress`}
                  aria-valuemin={0}
                  aria-valuemax={goal.target}
                  aria-valuenow={Math.min(goal.progress, goal.target)}
                >
                  <span style={{ width: `${percent}%` }} />
                </div>
                <div className="learning-goal-controls">
                  <label>
                    Update progress
                    <input
                      type="range"
                      min="0"
                      max={goal.target}
                      step="1"
                      value={Math.min(goal.progress, goal.target)}
                      onChange={(event) =>
                        updateGoal(goal.id, { progress: Number(event.target.value) })
                      }
                    />
                  </label>
                  <input
                    aria-label={`Progress value for ${goal.title}`}
                    type="number"
                    min="0"
                    max={goal.target}
                    value={Math.min(goal.progress, goal.target)}
                    onChange={(event) =>
                      updateGoal(goal.id, {
                        progress: Math.max(0, Math.min(goal.target, Number(event.target.value) || 0)),
                      })
                    }
                  />
                  {goal.dueDate && <small>Review by {goal.dueDate}</small>}
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}

type RulePhase = keyof Rulebook;
const phaseInfo: Record<RulePhase, { title: string; caption: string }> = {
  before: { title: "Before the trade", caption: "Prepare and decide whether your setup is present." },
  during: { title: "During the trade", caption: "Protect your plan while the position is open." },
  after: { title: "After the trade", caption: "Record the process, not just the result." },
};

export function RulesView({
  rules,
  onChange,
}: {
  rules: Rulebook;
  onChange: (rules: Rulebook) => void;
}) {
  const [phase, setPhase] = useState<RulePhase>("before");
  const [draft, setDraft] = useState("");
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const allRules = Object.values(rules).flat();
  const completed = (Object.keys(rules) as RulePhase[]).reduce(
    (count, key) =>
      count + rules[key].filter((_, index) => checked[`${key}-${index}`]).length,
    0,
  );
  const currentRules = rules[phase];

  function addRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim()) return;
    onChange({ ...rules, [phase]: [...currentRules, draft.trim()] });
    setDraft("");
  }

  function updateRule(index: number, text: string) {
    onChange({
      ...rules,
      [phase]: currentRules.map((rule, ruleIndex) => ruleIndex === index ? text : rule),
    });
  }

  function deleteRule(index: number) {
    onChange({
      ...rules,
      [phase]: currentRules.filter((_, ruleIndex) => ruleIndex !== index),
    });
  }

  return (
    <div className="page-content learning-page">
      <Intro icon={<Check size={19} />} title="Your trade-day rulebook">
        Use these three check-ins to make your own process visible. Edit the
        starter rules so they match your plan; the checklist resets when you
        leave this page.
      </Intro>
      <section className="learning-checkin card">
        <div>
          <span className="eyebrow">TODAY'S CHECK-IN</span>
          <strong>{completed} of {allRules.length} rules checked</strong>
        </div>
        <div className="learning-checkin-actions">
          <div className="learning-progress" role="progressbar" aria-valuenow={completed} aria-valuemax={allRules.length || 1}>
            <span style={{ width: `${allRules.length ? Math.min(100, (completed / allRules.length) * 100) : 0}%` }} />
          </div>
          <button
            className="secondary"
            type="button"
            onClick={() => setChecked({})}
          >
            <RotateCcw size={14} /> Reset
          </button>
        </div>
      </section>
      <div className="learning-phase-tabs" role="tablist" aria-label="Trade stages">
        {(Object.keys(phaseInfo) as RulePhase[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={phase === key}
            className={phase === key ? "active" : ""}
            onClick={() => setPhase(key)}
          >
            {phaseInfo[key].title}
          </button>
        ))}
      </div>
      <section className="card learning-rule-card">
        <div className="learning-form-heading">
          <h2>{phaseInfo[phase].title}</h2>
          <p>{phaseInfo[phase].caption}</p>
        </div>
        {currentRules.length === 0 ? (
          <p className="learning-muted">Add a rule that helps you pause and stay consistent.</p>
        ) : (
          <div className="learning-rule-list">
            {currentRules.map((rule, index) => {
              const id = `${phase}-${index}`;
              return (
                <div className={`learning-rule-row ${checked[id] ? "checked" : ""}`} key={id}>
                  <input
                    type="checkbox"
                    aria-label={`Mark rule ${index + 1} complete`}
                    checked={Boolean(checked[id])}
                    onChange={(event) =>
                      setChecked((previous) => ({ ...previous, [id]: event.target.checked }))
                    }
                  />
                  <input
                    aria-label={`Edit rule ${index + 1}`}
                    value={rule}
                    onChange={(event) => updateRule(index, event.target.value)}
                  />
                  <button
                    className="icon-btn"
                    type="button"
                    aria-label="Delete rule"
                    title="Delete rule"
                    onClick={() => deleteRule(index)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <form className="learning-inline-form" onSubmit={addRule}>
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Write a rule that supports your process"
            aria-label="New trade rule"
          />
          <button className="secondary" type="submit"><Plus size={15} /> Add rule</button>
        </form>
      </section>
      <div className="learning-note">
        A checklist supports your judgment; it does not place trades or guarantee results.
      </div>
    </div>
  );
}

export function RiskManagementView({
  trades,
  accountSize,
  riskPercent,
  currency,
  risk,
  onChange,
  openSettings,
}: {
  trades: Array<{ date: string; pnl: number }>;
  accountSize: number;
  riskPercent: number;
  currency: string;
  risk: RiskGuardrails;
  onChange: (risk: RiskGuardrails) => void;
  openSettings: () => void;
}) {
  const todayTrades = trades.filter((trade) => trade.date === localDate());
  const dailyPnl = todayTrades.reduce((sum, trade) => sum + trade.pnl, 0);
  const dailyLimit = Math.max(0, accountSize * risk.dailyLossLimitPercent / 100);
  const lossUsed = Math.max(0, -dailyPnl);
  const remaining = Math.max(0, dailyLimit - lossUsed);
  const tradeRisk = Math.max(0, accountSize * riskPercent / 100);
  const remainingTrades = Math.max(0, risk.maxTradesPerDay - todayTrades.length);
  const lossPercent = dailyLimit ? Math.min(100, (lossUsed / dailyLimit) * 100) : 0;

  return (
    <div className="page-content learning-page">
      <Intro icon={<CircleAlert size={19} />} title="Risk management">
        Set personal guardrails and review today’s exposure before adding another
        trade. These are planning tools, not financial advice or trade signals.
      </Intro>
      <section className="learning-risk-summary">
        <div className="card">
          <span>Configured risk per trade</span>
          <strong>{cash(tradeRisk, currency)}</strong>
          <small>{riskPercent}% of {cash(accountSize, currency)} · change in account settings</small>
          <button className="text-button" type="button" onClick={openSettings}>Open account settings</button>
        </div>
        <div className="card">
          <span>Daily loss guardrail</span>
          <strong>{cash(dailyLimit, currency)}</strong>
          <small>Remaining today: {cash(remaining, currency)}</small>
          <div className="learning-progress" role="progressbar" aria-label="Daily loss limit used" aria-valuenow={lossPercent} aria-valuemax={100}>
            <span className={lossPercent >= 80 ? "warning" : ""} style={{ width: `${lossPercent}%` }} />
          </div>
        </div>
        <div className="card">
          <span>Today's journal activity</span>
          <strong className={dailyPnl >= 0 ? "positive" : "negative"}>{cash(dailyPnl, currency)}</strong>
          <small>{todayTrades.length} trades logged · {remainingTrades} under your trade-count limit</small>
        </div>
      </section>
      <section className="card learning-form risk-settings">
        <div className="learning-form-heading">
          <h2>Personal limits</h2>
          <p>These are editable reminders for your own plan, not recommended thresholds.</p>
        </div>
        <div className="learning-form-row">
          <label>
            Daily loss limit (% of account)
            <input
              type="number"
              min="0.1"
              max="100"
              step="0.1"
              value={risk.dailyLossLimitPercent}
              onChange={(event) =>
                onChange({
                  ...risk,
                  dailyLossLimitPercent: Math.min(
                    100,
                    Math.max(0.1, Number(event.target.value) || 0.1),
                  ),
                })
              }
            />
          </label>
          <label>
            Maximum trades per day
            <input
              type="number"
              min="1"
              max="100"
              step="1"
              value={risk.maxTradesPerDay}
              onChange={(event) =>
                onChange({
                  ...risk,
                  maxTradesPerDay: Math.min(
                    100,
                    Math.max(1, Math.floor(Number(event.target.value) || 1)),
                  ),
                })
              }
            />
          </label>
        </div>
        <label>
          My risk reminder
          <textarea
            value={risk.reminder}
            onChange={(event) => onChange({ ...risk, reminder: event.target.value })}
            placeholder="Example: Stop for the day when I reach my own limit."
            rows={3}
          />
        </label>
      </section>
      {risk.reminder && (
        <div className="learning-reminder"><CircleAlert size={17} /> {risk.reminder}</div>
      )}
    </div>
  );
}

export function MindsetView({
  books,
  onChange,
}: {
  books: ReadingBook[];
  onChange: (books: ReadingBook[]) => void;
}) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [fileUrls, setFileUrls] = useState<Record<string, string>>({});
  const [fileMessage, setFileMessage] = useState("");
  const fileUrlsRef = useRef<Record<string, string>>({});
  const fileIdentity = books
    .filter((book) => book.fileName)
    .map((book) => book.id)
    .join("|");

  useEffect(() => {
    let cancelled = false;
    async function loadFiles() {
      const bookIds = fileIdentity ? fileIdentity.split("|") : [];
      const entries = await Promise.all(
        bookIds.map(async (bookId) => {
          const file = await loadReadingFile(bookId);
          if (!file) return null;
          return [bookId, URL.createObjectURL(file)] as const;
        }),
      );
      const next = Object.fromEntries(entries.filter((entry) => entry !== null));
      if (cancelled) {
        Object.values(next).forEach(URL.revokeObjectURL);
        return;
      }
      Object.values(fileUrlsRef.current).forEach(URL.revokeObjectURL);
      fileUrlsRef.current = next;
      setFileUrls(next);
    }
    void loadFiles().catch((error: unknown) => setFileMessage(`Could not load a saved file: ${String(error)}`));
    return () => { cancelled = true; };
  }, [fileIdentity]);

  useEffect(() => () => {
    Object.values(fileUrlsRef.current).forEach(URL.revokeObjectURL);
  }, []);

  function addBook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) return;
    onChange([
      ...books,
      {
        id: createId(),
        title: title.trim(),
        author: author.trim(),
        status: "Planned",
        currentPage: 0,
        totalPages: 0,
      },
    ]);
    setTitle("");
    setAuthor("");
  }

  function updateBook(id: string, patch: Partial<ReadingBook>) {
    onChange(books.map((book) => book.id === id ? { ...book, ...patch } : book));
  }

  function setBookFileUrl(bookId: string, file: File) {
    const next = { ...fileUrlsRef.current };
    if (next[bookId]) URL.revokeObjectURL(next[bookId]);
    next[bookId] = URL.createObjectURL(file);
    fileUrlsRef.current = next;
    setFileUrls(next);
  }

  async function attachFile(book: ReadingBook, event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!/\.(pdf|epub|txt|md|docx?)$/i.test(file.name)) {
      setFileMessage("Choose a PDF, EPUB, text, Markdown, or Word file.");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setFileMessage("Choose a file smaller than 25 MB.");
      return;
    }
    try {
      await saveReadingFile(book.id, file);
      setBookFileUrl(book.id, file);
      updateBook(book.id, { fileName: file.name, fileSize: file.size });
      setFileMessage(`${file.name} is saved on this device.`);
    } catch (error) {
      setFileMessage(`The file could not be saved: ${String(error)}`);
    }
  }

  async function removeBook(book: ReadingBook) {
    try {
      await deleteReadingFile(book.id);
      onChange(books.filter((item) => item.id !== book.id));
    } catch (error) {
      setFileMessage(`The saved file could not be removed: ${String(error)}`);
    }
  }

  return (
    <div className="page-content learning-page">
      <Intro icon={<BookOpen size={19} />} title="Mindset & reading">
        Keep a small, practical reading list. Track where you are and attach a
        resource to open it from this device.
      </Intro>
      <div className="learning-local-files">
        <Upload size={15} />
        Book details sync with your journal. Uploaded files stay in this
        browser/device; upload them again on another device or add a shared link to your notes.
      </div>
      <form className="card learning-form learning-book-form" onSubmit={addBook}>
        <div className="learning-form-heading">
          <h2>Add a book or reading</h2>
          <p>Build a reading habit one useful idea at a time.</p>
        </div>
        <div className="learning-form-row">
          <label>
            Title
            <input
              required
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Book or resource title"
            />
          </label>
          <label>
            Author
            <input value={author} onChange={(event) => setAuthor(event.target.value)} placeholder="Optional" />
          </label>
        </div>
        <button className="primary learning-submit" type="submit"><Plus size={16} /> Add to reading list</button>
      </form>
      {fileMessage && <p className="learning-feedback" role="status">{fileMessage}</p>}
      {books.length === 0 ? (
        <div className="card learning-empty">
          <BookOpen size={22} />
          <strong>Your reading list is ready</strong>
          <p>Add a book, then attach a PDF, EPUB, text, or Markdown file.</p>
        </div>
      ) : (
        <section className="learning-book-list" aria-label="Reading list">
          {books.map((book) => {
            const percent = book.totalPages > 0
              ? Math.min(100, Math.round(book.currentPage / book.totalPages * 100))
              : 0;
            return (
              <article className="card learning-book" key={book.id}>
                <div className="learning-card-heading">
                  <div>
                    <span className="learning-status">{book.status}</span>
                    <h3>{book.title}</h3>
                    {book.author && <p>{book.author}</p>}
                  </div>
                  <button className="icon-btn" type="button" title="Remove from reading list" aria-label={`Remove ${book.title}`} onClick={() => void removeBook(book)}>
                    <Trash2 size={15} />
                  </button>
                </div>
                <label className="learning-book-status">
                  Reading status
                  <select
                    value={book.status}
                    onChange={(event) => updateBook(book.id, { status: event.target.value as ReadingBook["status"] })}
                  >
                    <option>Planned</option>
                    <option>Reading</option>
                    <option>Finished</option>
                  </select>
                </label>
                <div className="learning-form-row">
                  <label>
                    Current page
                    <input
                      type="number"
                      min="0"
                      value={book.currentPage}
                      onChange={(event) => updateBook(book.id, {
                        currentPage: Math.max(0, Math.min(book.totalPages || Infinity, Number(event.target.value) || 0)),
                      })}
                    />
                  </label>
                  <label>
                    Total pages
                    <input
                      type="number"
                      min="0"
                      value={book.totalPages || ""}
                      onChange={(event) => {
                        const totalPages = Math.max(0, Number(event.target.value) || 0);
                        updateBook(book.id, {
                          totalPages,
                          currentPage: totalPages ? Math.min(book.currentPage, totalPages) : book.currentPage,
                        });
                      }}
                    />
                  </label>
                </div>
                {book.totalPages > 0 && (
                  <>
                    <div className="learning-progress-meta"><span>{book.currentPage} / {book.totalPages} pages</span><strong>{percent}%</strong></div>
                    <div className="learning-progress" role="progressbar" aria-label={`${book.title} reading progress`} aria-valuenow={book.currentPage} aria-valuemax={book.totalPages}>
                      <span style={{ width: `${percent}%` }} />
                    </div>
                  </>
                )}
                <div className="learning-file-actions">
                  <label className="secondary learning-file-picker">
                    <Upload size={14} /> {book.fileName ? "Replace file" : "Add a file"}
                    <input type="file" accept=".pdf,.epub,.txt,.md,.doc,.docx" onChange={(event) => void attachFile(book, event)} />
                  </label>
                  {fileUrls[book.id] && book.fileName ? (
                    <a className="secondary learning-download" href={fileUrls[book.id]} download={book.fileName}>
                      <Download size={14} /> Open / download
                    </a>
                  ) : book.fileName ? (
                    <span className="learning-file-missing">{book.fileName} · upload on this device to open</span>
                  ) : (
                    <span className="learning-muted">PDF, EPUB, text or Word · 25 MB max</span>
                  )}
                  {book.fileName && book.fileSize ? <small>{(book.fileSize / (1024 * 1024)).toFixed(1)} MB</small> : null}
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}

type IdeaDraft = Omit<MarketIdea, "id" | "createdAt">;
const emptyIdea: IdeaDraft = {
  title: "",
  market: "",
  thesis: "",
  confirmation: "",
  invalidation: "",
  status: "Exploring",
};

export function MarketIdeasView({
  ideas,
  onChange,
}: {
  ideas: MarketIdea[];
  onChange: (ideas: MarketIdea[]) => void;
}) {
  const [draft, setDraft] = useState<IdeaDraft>(emptyIdea);
  const [draftFiles, setDraftFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  async function addIdea(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim() && !draft.market.trim()) return;
    setSaving(true);
    setSaveError("");
    const id = createId();
    try {
      const attachments = await uploadLearningAttachments(
        "ideas",
        id,
        draftFiles,
      );
      onChange([
        { ...draft, id, createdAt: localDate(), attachments },
        ...ideas,
      ]);
      setDraft(emptyIdea);
      setDraftFiles([]);
    } catch (error) {
      setSaveError(`Idea was not saved: ${String(error)}`);
    } finally {
      setSaving(false);
    }
  }

  function updateIdea(id: string, patch: Partial<MarketIdea>) {
    onChange(ideas.map((idea) => idea.id === id ? { ...idea, ...patch } : idea));
  }

  return (
    <div className="page-content learning-page">
      <Intro icon={<Target size={19} />} title="Market ideas">
        Write down the scenario, what would confirm it, and what would prove
        it wrong. This is a research journal—not a signal or a recommendation.
      </Intro>
      <form className="card learning-form" onSubmit={addIdea}>
        <div className="learning-form-heading">
          <h2>Capture an idea</h2>
          <p>Keep a clear invalidation point so an idea can change when evidence changes.</p>
        </div>
        <div className="learning-form-row">
          <label>
            Idea title
            <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="Example: Wait for a pullback at a key level" />
          </label>
          <label>
            Market / symbol
            <input value={draft.market} onChange={(event) => setDraft({ ...draft, market: event.target.value })} placeholder="Optional" />
          </label>
        </div>
        <label>
          What is the idea?
          <textarea rows={3} value={draft.thesis} onChange={(event) => setDraft({ ...draft, thesis: event.target.value })} placeholder="Context and reasoning" />
        </label>
        <div className="learning-form-row">
          <label>
            What would confirm it?
            <textarea rows={2} value={draft.confirmation} onChange={(event) => setDraft({ ...draft, confirmation: event.target.value })} />
          </label>
          <label>
            What would invalidate it?
            <textarea rows={2} value={draft.invalidation} onChange={(event) => setDraft({ ...draft, invalidation: event.target.value })} />
          </label>
        </div>
        <AttachmentPicker files={draftFiles} onChange={setDraftFiles} />
        {saveError && <p className="learning-attachment-error" role="alert">{saveError}</p>}
        <button className="primary learning-submit" type="submit" disabled={saving}>
          <Plus size={16} /> {saving ? "Saving…" : "Save idea"}
        </button>
      </form>
      {ideas.length === 0 ? (
        <div className="card learning-empty">
          <Target size={22} />
          <strong>No ideas written yet</strong>
          <p>Capture observations before they become decisions.</p>
        </div>
      ) : (
        <section className="learning-idea-list" aria-label="Market ideas">
          {ideas.map((idea) => (
            <article className="card learning-idea" key={idea.id}>
              <div className="learning-card-heading">
                <div>
                  <span className="learning-status">{idea.market || "Market idea"} · {idea.createdAt}</span>
                  <h3>{idea.title || idea.market}</h3>
                </div>
                <button className="icon-btn" type="button" title="Delete idea" aria-label="Delete idea" onClick={() => onChange(ideas.filter((item) => item.id !== idea.id))}>
                  <Trash2 size={15} />
                </button>
              </div>
              <label>
                Status
                <select value={idea.status} onChange={(event) => updateIdea(idea.id, { status: event.target.value as MarketIdea["status"] })}>
                  <option>Exploring</option>
                  <option>Watching</option>
                  <option>Invalidated</option>
                  <option>Archived</option>
                </select>
              </label>
              <label>Thesis<textarea rows={3} value={idea.thesis} onChange={(event) => updateIdea(idea.id, { thesis: event.target.value })} /></label>
              <div className="learning-form-row">
                <label>Confirmation<textarea rows={2} value={idea.confirmation} onChange={(event) => updateIdea(idea.id, { confirmation: event.target.value })} /></label>
                <label>Invalidation<textarea rows={2} value={idea.invalidation} onChange={(event) => updateIdea(idea.id, { invalidation: event.target.value })} /></label>
              </div>
              <AttachmentManager
                scope="ideas"
                recordId={idea.id}
                attachments={idea.attachments ?? []}
                onChange={(attachments) => updateIdea(idea.id, { attachments })}
              />
            </article>
          ))}
        </section>
      )}
    </div>
  );
}

const mistakeSuggestions: Record<MistakeType, string> = {
  FOMO: "Pause and wait for your written setup; if it is missed, record it as a missed opportunity rather than chasing.",
  "Revenge trading": "Step away after a loss and review your plan before deciding whether another trade is appropriate.",
  "Moved a planned stop": "Write down the invalidation point before entry and avoid widening it to escape discomfort.",
  "Oversized risk": "Check the account risk setting and position calculation before you enter.",
  "Ignored my rules": "Keep the rules checklist visible and mark each stage before moving on.",
  Other: "Name the trigger, choose one small process change, and review it before your next session.",
};
const mistakeTypes: MistakeType[] = [
  "FOMO",
  "Revenge trading",
  "Moved a planned stop",
  "Oversized risk",
  "Ignored my rules",
  "Other",
];

export function MistakesView({
  mistakes,
  onChange,
}: {
  mistakes: MistakeLog[];
  onChange: (mistakes: MistakeLog[]) => void;
}) {
  const [type, setType] = useState<MistakeType>("FOMO");
  const [whatHappened, setWhatHappened] = useState("");
  const [trigger, setTrigger] = useState("");
  const [betterResponse, setBetterResponse] = useState("");
  const [reminderDate, setReminderDate] = useState("");
  const [showSuggestion, setShowSuggestion] = useState(false);
  const [draftFiles, setDraftFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const due = mistakes.filter((mistake) =>
    !mistake.reviewed && (!mistake.reminderDate || mistake.reminderDate <= localDate()),
  );

  async function addMistake(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!whatHappened.trim()) return;
    setSaving(true);
    setSaveError("");
    const id = createId();
    try {
      const attachments = await uploadLearningAttachments(
        "mistakes",
        id,
        draftFiles,
      );
      onChange([
        {
          id,
          date: localDate(),
          type,
          whatHappened: whatHappened.trim(),
          trigger: trigger.trim(),
          betterResponse: betterResponse.trim(),
          reminderDate,
          reviewed: false,
          attachments,
        },
        ...mistakes,
      ]);
      setWhatHappened("");
      setTrigger("");
      setBetterResponse("");
      setReminderDate("");
      setShowSuggestion(false);
      setDraftFiles([]);
    } catch (error) {
      setSaveError(`Lesson was not saved: ${String(error)}`);
    } finally {
      setSaving(false);
    }
  }

  function updateMistake(id: string, patch: Partial<MistakeLog>) {
    onChange(mistakes.map((mistake) => mistake.id === id ? { ...mistake, ...patch } : mistake));
  }

  return (
    <div className="page-content learning-page">
      <Intro icon={<RotateCcw size={19} />} title="Mistakes → lessons">
        Record what happened without shame, then choose a practical correction.
        Set a reminder so the lesson comes back before a future session.
      </Intro>
      <div className={`learning-reminder ${due.length ? "learning-reminder-due" : ""}`}>
        {due.length ? <CircleAlert size={17} /> : <CircleCheck size={17} />}
        {due.length
          ? `${due.length} lesson${due.length === 1 ? "" : "s"} to review before trading.`
          : "No lessons are due for review right now."}
      </div>
      <form className="card learning-form" onSubmit={addMistake}>
        <div className="learning-form-heading">
          <h2>Turn a mistake into a plan</h2>
          <p>Write the trigger and the response you want to practice next time.</p>
        </div>
        <label>
          Pattern
          <select value={type} onChange={(event) => { setType(event.target.value as MistakeType); setShowSuggestion(false); }}>
            {mistakeTypes.map((mistakeType) => <option key={mistakeType}>{mistakeType}</option>)}
          </select>
        </label>
        <label>
          What happened?
          <textarea required rows={3} value={whatHappened} onChange={(event) => setWhatHappened(event.target.value)} placeholder="Describe the decision, not yourself." />
        </label>
        <label>
          What was the trigger?
          <textarea rows={2} value={trigger} onChange={(event) => setTrigger(event.target.value)} placeholder="For example: urgency, frustration, or a changed market condition." />
        </label>
        <label>
          My better response next time
          <textarea rows={2} value={betterResponse} onChange={(event) => setBetterResponse(event.target.value)} placeholder="Write one action you can actually take." />
        </label>
        <div className="learning-form-row">
          <label>
            Remind me on
            <input type="date" value={reminderDate} onChange={(event) => setReminderDate(event.target.value)} />
          </label>
          <button className="secondary learning-suggestion-button" type="button" onClick={() => setShowSuggestion(!showSuggestion)}>
            <CircleAlert size={15} /> {showSuggestion ? "Hide suggestion" : "Suggest a correction"}
          </button>
        </div>
        {showSuggestion && (
          <div className="learning-suggestion">
            <strong>Process suggestion</strong>
            <p>{mistakeSuggestions[type]}</p>
            <small>Use, edit, or ignore this prompt—it is not a trade signal.</small>
          </div>
        )}
        <AttachmentPicker files={draftFiles} onChange={setDraftFiles} />
        {saveError && <p className="learning-attachment-error" role="alert">{saveError}</p>}
        <button className="primary learning-submit" type="submit" disabled={saving}>
          <Plus size={16} /> {saving ? "Saving…" : "Save lesson"}
        </button>
      </form>
      {mistakes.length === 0 ? (
        <div className="card learning-empty">
          <RotateCcw size={22} />
          <strong>Your lessons will build here</strong>
          <p>Capture one process lesson at a time; the reminder is private to your journal.</p>
        </div>
      ) : (
        <section className="learning-mistake-list" aria-label="Mistake lessons">
          {mistakes.map((mistake) => (
            <article className={`card learning-mistake ${mistake.reviewed ? "reviewed" : ""}`} key={mistake.id}>
              <div className="learning-card-heading">
                <div>
                  <span className="learning-status">{mistake.type} · {mistake.date}</span>
                  <h3>{mistake.whatHappened}</h3>
                </div>
                <button className="icon-btn" type="button" title={mistake.reviewed ? "Mark as not reviewed" : "Mark lesson reviewed"} onClick={() => updateMistake(mistake.id, { reviewed: !mistake.reviewed })}>
                  {mistake.reviewed ? <RotateCcw size={15} /> : <Check size={15} />}
                </button>
              </div>
              {mistake.trigger && <p><strong>Trigger:</strong> {mistake.trigger}</p>}
              <label>
                Better response
                <textarea rows={2} value={mistake.betterResponse} onChange={(event) => updateMistake(mistake.id, { betterResponse: event.target.value })} />
              </label>
              <AttachmentManager
                scope="mistakes"
                recordId={mistake.id}
                attachments={mistake.attachments ?? []}
                onChange={(attachments) => updateMistake(mistake.id, { attachments })}
              />
              <div className="learning-mistake-footer">
                <label>
                  Reminder date
                  <input type="date" value={mistake.reminderDate} onChange={(event) => updateMistake(mistake.id, { reminderDate: event.target.value })} />
                </label>
                <span className={mistake.reviewed ? "learning-status done" : "learning-status"}>
                  {mistake.reviewed ? "Reviewed" : "Needs review"}
                </span>
                <button className="icon-btn" type="button" title="Delete lesson" aria-label="Delete lesson" onClick={() => onChange(mistakes.filter((item) => item.id !== mistake.id))}>
                  <Trash2 size={15} />
                </button>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
