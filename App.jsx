import { useState, useEffect, useCallback } from "react";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  "https://hsngiwcxwqtqaidosyxq.supabase.co",
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imhzbmdpd2N4d3F0cWFpZG9zeXhxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUxMTkxMzgsImV4cCI6MjA5MDY5NTEzOH0.YETptliCbOvyTpJF_xKZXITeekRgeB3m39f2GtCY4so"
);

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const WEEKDAYS_FULL = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

function getWeekStart(date = new Date()) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatDate(d) {
  return d.toISOString().split("T")[0];
}

function getStatus(task) {
  if (task.completed_at) return "green";
  const now = new Date();
  const due = new Date(task.due_date + "T22:00:00");
  const dueDay = new Date(task.due_date + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (now > due) return "red";
  if (dueDay <= today) return "yellow";
  return "gray";
}

const statusColors = {
  green: { bg: "#d1fae5", border: "#10b981", dot: "#10b981", label: "Erledigt" },
  yellow: { bg: "#fef9c3", border: "#eab308", dot: "#eab308", label: "Heute fällig" },
  red: { bg: "#fee2e2", border: "#ef4444", dot: "#ef4444", label: "Überfällig" },
  gray: { bg: "#f3f4f6", border: "#d1d5db", dot: "#9ca3af", label: "Ausstehend" },
};

export default function App() {
  const [user, setUser] = useState(null);
  const [members, setMembers] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [reports, setReports] = useState([]);
  const [confirmations, setConfirmations] = useState([]);
  const [view, setView] = useState("week"); // week | admin | report
  const [selectedMember, setSelectedMember] = useState(null);
  const [weekOffset, setWeekOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [modal, setModal] = useState(null); // null | 'addTask' | 'addTemplate' | 'editTemplate' | 'report'
  const [loginForm, setLoginForm] = useState({ name: "", password: "" });
  const [loginError, setLoginError] = useState("");

  const weekStart = getWeekStart(new Date(Date.now() + weekOffset * 7 * 86400000));
  const weekDates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    return d;
  });

  const loadData = useCallback(async () => {
    const [{ data: m }, { data: t }, { data: tpl }, { data: r }, { data: c }] = await Promise.all([
      supabase.from("members").select("*"),
      supabase.from("tasks").select("*").order("due_date"),
      supabase.from("task_templates").select("*"),
      supabase.from("weekly_reports").select("*").order("week_start", { ascending: false }),
      supabase.from("report_confirmations").select("*"),
    ]);
    setMembers(m || []);
    setTasks(t || []);
    setTemplates(tpl || []);
    setReports(r || []);
    setConfirmations(c || []);
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // Auto-generate recurring tasks for current week
  useEffect(() => {
    if (!templates.length) return;
    const generateTasks = async () => {
      const weekDatesStr = weekDates.map(d => formatDate(d));
      for (const tpl of templates.filter(t => t.is_active && t.is_recurring)) {
        for (const date of weekDates) {
          const dayIdx = (date.getDay() + 6) % 7; // 0=Mo
          if (tpl.recurrence_type === "daily" || 
              (tpl.recurrence_type === "weekly" && tpl.default_due_weekday === dayIdx)) {
            const dateStr = formatDate(date);
            const exists = tasks.find(t => t.template_id === tpl.id && t.due_date === dateStr);
            if (!exists) {
              await supabase.from("tasks").insert({
                template_id: tpl.id,
                title: tpl.title,
                description: tpl.description,
                assigned_to: tpl.assigned_to,
                due_date: dateStr,
                is_recurring: true,
              });
            }
          }
        }
      }
      await loadData();
    };
    generateTasks();
  }, [templates, weekStart.toISOString()]);

  async function handleLogin() {
    setLoginError("");
    const { data } = await supabase
      .from("members")
      .select("*")
      .eq("name", loginForm.name)
      .single();
    if (!data || data.password_hash !== loginForm.password) {
      setLoginError("Name oder Passwort falsch.");
      return;
    }
    setUser(data);
    setSelectedMember(data.id);
  }

  async function completeTask(task) {
    await supabase.from("tasks").update({
      completed_at: new Date().toISOString(),
      completed_by: user.id,
    }).eq("id", task.id);
    await loadData();
  }

  async function uncompleteTask(task) {
    await supabase.from("tasks").update({ completed_at: null, completed_by: null }).eq("id", task.id);
    await loadData();
  }

  async function confirmReport(report) {
    const existing = confirmations.find(c => c.report_id === report.id && c.member_id === selectedMember);
    if (existing) return;
    await supabase.from("report_confirmations").insert({
      report_id: report.id,
      member_id: selectedMember,
      confirmed_by: user.id,
    });
    await loadData();
  }

  const visibleTasks = tasks.filter(t => {
    const d = new Date(t.due_date);
    return d >= weekDates[0] && d <= weekDates[6];
  });

  const myTasks = visibleTasks.filter(t => t.assigned_to === selectedMember);
  const todayStr = formatDate(new Date());
  const todayTasks = myTasks.filter(t => t.due_date === todayStr);

  if (!user) {
    return (
      <div style={styles.loginWrap}>
        <div style={styles.loginCard}>
          <div style={styles.loginLogo}>🏠</div>
          <h1 style={styles.loginTitle}>Unser Zuhause</h1>
          <p style={styles.loginSub}>Haushalt gemeinsam organisieren</p>
          <input
            style={styles.input}
            placeholder="Dein Name"
            value={loginForm.name}
            onChange={e => setLoginForm(f => ({ ...f, name: e.target.value }))}
          />
          <input
            style={styles.input}
            type="password"
            placeholder="Passwort"
            value={loginForm.password}
            onChange={e => setLoginForm(f => ({ ...f, password: e.target.value }))}
            onKeyDown={e => e.key === "Enter" && handleLogin()}
          />
          {loginError && <p style={styles.error}>{loginError}</p>}
          <button style={styles.btnPrimary} onClick={handleLogin}>Anmelden</button>
          <p style={styles.hint}>Noch kein Konto? Admin anlegen lassen.</p>
        </div>
      </div>
    );
  }

  const latestReport = reports[0];
  const hasConfirmed = latestReport && confirmations.find(
    c => c.report_id === latestReport.id && c.member_id === selectedMember
  );

  return (
    <div style={styles.app}>
      {/* Header */}
      <header style={styles.header}>
        <span style={styles.headerLogo}>🏠 Unser Zuhause</span>
        <div style={styles.headerRight}>
          {user.is_admin && (
            <select
              style={styles.memberSelect}
              value={selectedMember}
              onChange={e => setSelectedMember(e.target.value)}
            >
              {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          )}
          <span style={styles.headerUser}>👤 {user.name}</span>
          <button style={styles.btnLogout} onClick={() => setUser(null)}>Abmelden</button>
        </div>
      </header>

      {/* Nav */}
      <nav style={styles.nav}>
        {["week", "today", ...(user.is_admin ? ["admin"] : []), "report"].map(v => (
          <button
            key={v}
            style={{ ...styles.navBtn, ...(view === v ? styles.navBtnActive : {}) }}
            onClick={() => setView(v)}
          >
            {{ week: "📅 Woche", today: "☀️ Heute", admin: "⚙️ Admin", report: "📊 Bericht" }[v]}
          </button>
        ))}
      </nav>

      <main style={styles.main}>
        {/* WEEK VIEW */}
        {view === "week" && (
          <div>
            <div style={styles.weekNav}>
              <button style={styles.weekNavBtn} onClick={() => setWeekOffset(o => o - 1)}>← Vorwoche</button>
              <span style={styles.weekLabel}>
                {weekDates[0].toLocaleDateString("de-DE", { day: "2-digit", month: "short" })} –{" "}
                {weekDates[6].toLocaleDateString("de-DE", { day: "2-digit", month: "short", year: "numeric" })}
              </span>
              <button style={styles.weekNavBtn} onClick={() => setWeekOffset(o => o + 1)}>Nächste Woche →</button>
            </div>
            <div style={styles.weekGrid}>
              {weekDates.map((date, i) => {
                const dateStr = formatDate(date);
                const isToday = dateStr === todayStr;
                const dayTasks = visibleTasks.filter(t =>
                  t.due_date === dateStr && t.assigned_to === selectedMember
                );
                return (
                  <div key={i} style={{ ...styles.dayCol, ...(isToday ? styles.dayColToday : {}) }}>
                    <div style={styles.dayHeader}>
                      <span style={styles.dayName}>{WEEKDAYS[i]}</span>
                      <span style={styles.dayDate}>{date.getDate()}</span>
                    </div>
                    {dayTasks.length === 0 && <p style={styles.noTasks}>–</p>}
                    {dayTasks.map(task => (
                      <TaskCard key={task.id} task={task} user={user} onComplete={completeTask} onUncomplete={uncompleteTask} />
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TODAY VIEW */}
        {view === "today" && (
          <div style={styles.section}>
            <h2 style={styles.sectionTitle}>☀️ Heute – {new Date().toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "long" })}</h2>
            {todayTasks.length === 0 ? (
              <p style={styles.empty}>Keine Aufgaben für heute 🎉</p>
            ) : (
              todayTasks.map(task => (
                <TaskCard key={task.id} task={task} user={user} onComplete={completeTask} onUncomplete={uncompleteTask} large />
              ))
            )}
            <h3 style={{ ...styles.sectionTitle, marginTop: 32 }}>Offene Aufgaben aus früheren Tagen</h3>
            {tasks.filter(t => t.assigned_to === selectedMember && !t.completed_at && t.due_date < todayStr).map(task => (
              <TaskCard key={task.id} task={task} user={user} onComplete={completeTask} onUncomplete={uncompleteTask} large />
            ))}
          </div>
        )}

        {/* ADMIN VIEW */}
        {view === "admin" && user.is_admin && (
          <div style={styles.section}>
            <h2 style={styles.sectionTitle}>⚙️ Verwaltung</h2>

            {/* Members */}
            <div style={styles.card}>
              <div style={styles.cardHeader}>
                <h3 style={styles.cardTitle}>Mitglieder</h3>
                <button style={styles.btnSmall} onClick={() => setModal("addMember")}>+ Mitglied</button>
              </div>
              {members.map(m => (
                <div key={m.id} style={styles.memberRow}>
                  <span>{m.name} {m.is_admin ? "👑" : ""} {m.no_phone ? "📵" : ""}</span>
                </div>
              ))}
            </div>

            {/* Templates */}
            <div style={styles.card}>
              <div style={styles.cardHeader}>
                <h3 style={styles.cardTitle}>Regelmäßige Aufgaben</h3>
                <button style={styles.btnSmall} onClick={() => setModal("addTemplate")}>+ Vorlage</button>
              </div>
              {templates.filter(t => t.is_recurring).map(tpl => (
                <TemplateRow key={tpl.id} tpl={tpl} members={members} onEdit={() => setModal({ type: "editTemplate", tpl })} supabase={supabase} onRefresh={loadData} />
              ))}
            </div>

            {/* Sporadic tasks */}
            <div style={styles.card}>
              <div style={styles.cardHeader}>
                <h3 style={styles.cardTitle}>Sporadische Aufgabe zuweisen</h3>
                <button style={styles.btnSmall} onClick={() => setModal("addTask")}>+ Aufgabe</button>
              </div>
              {tasks.filter(t => !t.is_recurring && new Date(t.due_date) >= weekDates[0]).map(task => (
                <div key={task.id} style={styles.memberRow}>
                  <span>{task.title}</span>
                  <span style={{ fontSize: 13, color: "#6b7280" }}>
                    {members.find(m => m.id === task.assigned_to)?.name} · {task.due_date}
                  </span>
                  <StatusDot status={getStatus(task)} />
                </div>
              ))}
            </div>

            {/* Weekly report */}
            <div style={styles.card}>
              <div style={styles.cardHeader}>
                <h3 style={styles.cardTitle}>Wochenbericht erstellen</h3>
                <button style={styles.btnSmall} onClick={() => setModal("createReport")}>+ Bericht</button>
              </div>
            </div>
          </div>
        )}

        {/* REPORT VIEW */}
        {view === "report" && (
          <div style={styles.section}>
            <h2 style={styles.sectionTitle}>📊 Wochenberichte</h2>
            {reports.length === 0 && <p style={styles.empty}>Noch kein Bericht vorhanden.</p>}
            {reports.map(report => {
              const confirmed = confirmations.filter(c => c.report_id === report.id);
              const myConfirm = confirmed.find(c => c.member_id === selectedMember);
              return (
                <div key={report.id} style={styles.card}>
                  <div style={styles.cardHeader}>
                    <h3 style={styles.cardTitle}>
                      Woche {new Date(report.week_start).toLocaleDateString("de-DE", { day: "2-digit", month: "short" })} –{" "}
                      {new Date(report.week_end).toLocaleDateString("de-DE", { day: "2-digit", month: "short", year: "numeric" })}
                    </h3>
                  </div>
                  <p style={{ whiteSpace: "pre-wrap", fontSize: 15, color: "#374151", lineHeight: 1.6 }}>{report.report_text}</p>
                  <div style={styles.confirmRow}>
                    <div>
                      {members.map(m => {
                        const c = confirmed.find(cc => cc.member_id === m.id);
                        return (
                          <span key={m.id} style={{ ...styles.confirmBadge, background: c ? "#d1fae5" : "#f3f4f6", color: c ? "#065f46" : "#9ca3af" }}>
                            {c ? "✓" : "○"} {m.name}
                          </span>
                        );
                      })}
                    </div>
                    {!myConfirm && (
                      <button style={styles.btnPrimary} onClick={() => confirmReport(report)}>
                        Gelesen & bestätigt
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* MODALS */}
      {modal && (
        <ModalOverlay onClose={() => setModal(null)}>
          {modal === "addMember" && (
            <AddMemberForm supabase={supabase} onDone={() => { setModal(null); loadData(); }} />
          )}
          {modal === "addTemplate" && (
            <AddTemplateForm supabase={supabase} members={members} onDone={() => { setModal(null); loadData(); }} />
          )}
          {modal === "addTask" && (
            <AddTaskForm supabase={supabase} members={members} onDone={() => { setModal(null); loadData(); }} />
          )}
          {modal === "createReport" && (
            <CreateReportForm supabase={supabase} tasks={tasks} members={members} weekDates={weekDates} onDone={() => { setModal(null); loadData(); }} />
          )}
          {modal?.type === "editTemplate" && (
            <EditTemplateForm supabase={supabase} members={members} tpl={modal.tpl} onDone={() => { setModal(null); loadData(); }} />
          )}
        </ModalOverlay>
      )}
    </div>
  );
}

function TaskCard({ task, user, onComplete, onUncomplete, large }) {
  const status = getStatus(task);
  const sc = statusColors[status];
  return (
    <div style={{
      ...styles.taskCard,
      background: sc.bg,
      borderLeft: `4px solid ${sc.border}`,
      ...(large ? { marginBottom: 12, padding: "14px 16px" } : {}),
    }}>
      <div style={styles.taskTop}>
        <span style={{ ...styles.taskTitle, ...(task.completed_at ? { textDecoration: "line-through", opacity: 0.6 } : {}) }}>
          {task.title}
        </span>
        <StatusDot status={status} />
      </div>
      {task.description && <p style={styles.taskDesc}>{task.description}</p>}
      <div style={styles.taskBottom}>
        <span style={styles.taskDate}>{task.due_date}</span>
        {task.completed_at ? (
          (user.is_admin || task.completed_by === user.id) && (
            <button style={styles.btnTiny} onClick={() => onUncomplete(task)}>Rückgängig</button>
          )
        ) : (
          <button style={{ ...styles.btnTiny, background: "#10b981", color: "#fff" }} onClick={() => onComplete(task)}>
            ✓ Erledigt
          </button>
        )}
      </div>
    </div>
  );
}

function StatusDot({ status }) {
  return (
    <span style={{
      display: "inline-block",
      width: 10, height: 10,
      borderRadius: "50%",
      background: statusColors[status].dot,
      marginLeft: 6,
      flexShrink: 0,
    }} title={statusColors[status].label} />
  );
}

function TemplateRow({ tpl, members, onEdit, supabase, onRefresh }) {
  const member = members.find(m => m.id === tpl.assigned_to);
  return (
    <div style={styles.memberRow}>
      <div>
        <strong>{tpl.title}</strong>
        <span style={{ fontSize: 12, color: "#6b7280", marginLeft: 8 }}>
          {tpl.recurrence_type === "daily" ? "täglich" : `wöchentlich · ${WEEKDAYS_FULL[tpl.default_due_weekday] || ""}`}
        </span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 13, color: "#374151" }}>{member?.name || "Nicht zugewiesen"}</span>
        <button style={styles.btnTiny} onClick={onEdit}>Bearbeiten</button>
        <button style={{ ...styles.btnTiny, background: tpl.is_active ? "#fee2e2" : "#d1fae5" }} onClick={async () => {
          await supabase.from("task_templates").update({ is_active: !tpl.is_active }).eq("id", tpl.id);
          onRefresh();
        }}>{tpl.is_active ? "Deaktivieren" : "Aktivieren"}</button>
      </div>
    </div>
  );
}

function ModalOverlay({ children, onClose }) {
  return (
    <div style={styles.overlay} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={styles.modalCard}>
        <button style={styles.modalClose} onClick={onClose}>✕</button>
        {children}
      </div>
    </div>
  );
}

function AddMemberForm({ supabase, onDone }) {
  const [form, setForm] = useState({ name: "", password: "", is_admin: false, no_phone: false });
  const [err, setErr] = useState("");
  async function submit() {
    if (!form.name || !form.password) { setErr("Alle Felder ausfüllen."); return; }
    const { error } = await supabase.from("members").insert({
      name: form.name,
      password_hash: form.password,
      is_admin: form.is_admin,
      no_phone: form.no_phone,
    });
    if (error) { setErr(error.message); return; }
    onDone();
  }
  return (
    <div>
      <h3 style={styles.modalTitle}>Mitglied anlegen</h3>
      <input style={styles.input} placeholder="Name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
      <input style={styles.input} placeholder="Passwort" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} />
      <label style={styles.checkLabel}><input type="checkbox" checked={form.is_admin} onChange={e => setForm(f => ({ ...f, is_admin: e.target.checked }))} /> Admin</label>
      <label style={styles.checkLabel}><input type="checkbox" checked={form.no_phone} onChange={e => setForm(f => ({ ...f, no_phone: e.target.checked }))} /> Kein Handy (Admin bestätigt)</label>
      {err && <p style={styles.error}>{err}</p>}
      <button style={styles.btnPrimary} onClick={submit}>Anlegen</button>
    </div>
  );
}

function AddTemplateForm({ supabase, members, onDone }) {
  const [form, setForm] = useState({ title: "", description: "", recurrence_type: "weekly", default_due_weekday: 0, assigned_to: "" });
  const [err, setErr] = useState("");
  async function submit() {
    if (!form.title || !form.assigned_to) { setErr("Titel und Mitglied angeben."); return; }
    const { error } = await supabase.from("task_templates").insert({
      title: form.title,
      description: form.description,
      is_recurring: true,
      recurrence_type: form.recurrence_type,
      default_due_weekday: form.recurrence_type === "weekly" ? parseInt(form.default_due_weekday) : null,
      assigned_to: form.assigned_to,
    });
    if (error) { setErr(error.message); return; }
    onDone();
  }
  return (
    <div>
      <h3 style={styles.modalTitle}>Regelmäßige Aufgabe anlegen</h3>
      <input style={styles.input} placeholder="Titel" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
      <input style={styles.input} placeholder="Beschreibung (optional)" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
      <select style={styles.input} value={form.recurrence_type} onChange={e => setForm(f => ({ ...f, recurrence_type: e.target.value }))}>
        <option value="daily">Täglich</option>
        <option value="weekly">Wöchentlich</option>
      </select>
      {form.recurrence_type === "weekly" && (
        <select style={styles.input} value={form.default_due_weekday} onChange={e => setForm(f => ({ ...f, default_due_weekday: e.target.value }))}>
          {WEEKDAYS_FULL.map((d, i) => <option key={i} value={i}>{d}</option>)}
        </select>
      )}
      <select style={styles.input} value={form.assigned_to} onChange={e => setForm(f => ({ ...f, assigned_to: e.target.value }))}>
        <option value="">Mitglied wählen...</option>
        {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      {err && <p style={styles.error}>{err}</p>}
      <button style={styles.btnPrimary} onClick={submit}>Anlegen</button>
    </div>
  );
}

function EditTemplateForm({ supabase, members, tpl, onDone }) {
  const [form, setForm] = useState({
    title: tpl.title,
    recurrence_type: tpl.recurrence_type,
    default_due_weekday: tpl.default_due_weekday ?? 0,
    assigned_to: tpl.assigned_to ?? "",
  });
  const [err, setErr] = useState("");
  async function submit() {
    const { error } = await supabase.from("task_templates").update({
      title: form.title,
      recurrence_type: form.recurrence_type,
      default_due_weekday: form.recurrence_type === "weekly" ? parseInt(form.default_due_weekday) : null,
      assigned_to: form.assigned_to || null,
    }).eq("id", tpl.id);
    if (error) { setErr(error.message); return; }
    onDone();
  }
  return (
    <div>
      <h3 style={styles.modalTitle}>Vorlage bearbeiten</h3>
      <input style={styles.input} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
      <select style={styles.input} value={form.recurrence_type} onChange={e => setForm(f => ({ ...f, recurrence_type: e.target.value }))}>
        <option value="daily">Täglich</option>
        <option value="weekly">Wöchentlich</option>
      </select>
      {form.recurrence_type === "weekly" && (
        <select style={styles.input} value={form.default_due_weekday} onChange={e => setForm(f => ({ ...f, default_due_weekday: e.target.value }))}>
          {WEEKDAYS_FULL.map((d, i) => <option key={i} value={i}>{d}</option>)}
        </select>
      )}
      <select style={styles.input} value={form.assigned_to} onChange={e => setForm(f => ({ ...f, assigned_to: e.target.value }))}>
        <option value="">Mitglied wählen...</option>
        {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      {err && <p style={styles.error}>{err}</p>}
      <button style={styles.btnPrimary} onClick={submit}>Speichern</button>
    </div>
  );
}

function AddTaskForm({ supabase, members, onDone }) {
  const [form, setForm] = useState({ title: "", description: "", assigned_to: "", due_date: formatDate(new Date()) });
  const [err, setErr] = useState("");
  async function submit() {
    if (!form.title || !form.assigned_to || !form.due_date) { setErr("Alle Pflichtfelder ausfüllen."); return; }
    const { error } = await supabase.from("tasks").insert({
      title: form.title,
      description: form.description,
      assigned_to: form.assigned_to,
      due_date: form.due_date,
      is_recurring: false,
    });
    if (error) { setErr(error.message); return; }
    onDone();
  }
  return (
    <div>
      <h3 style={styles.modalTitle}>Sporadische Aufgabe zuweisen</h3>
      <input style={styles.input} placeholder="Titel" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
      <input style={styles.input} placeholder="Beschreibung (optional)" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
      <select style={styles.input} value={form.assigned_to} onChange={e => setForm(f => ({ ...f, assigned_to: e.target.value }))}>
        <option value="">Mitglied wählen...</option>
        {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <input style={styles.input} type="date" value={form.due_date} onChange={e => setForm(f => ({ ...f, due_date: e.target.value }))} />
      {err && <p style={styles.error}>{err}</p>}
      <button style={styles.btnPrimary} onClick={submit}>Zuweisen</button>
    </div>
  );
}

function CreateReportForm({ supabase, tasks, members, weekDates, onDone }) {
  const weekStr = `${weekDates[0].toLocaleDateString("de-DE", { day: "2-digit", month: "short" })} – ${weekDates[6].toLocaleDateString("de-DE", { day: "2-digit", month: "short", year: "numeric" })}`;

  // Auto-generate report text
  const completed = tasks.filter(t => t.completed_at && t.due_date >= formatDate(weekDates[0]) && t.due_date <= formatDate(weekDates[6]));
  const overdue = tasks.filter(t => !t.completed_at && t.due_date < formatDate(new Date()));

  let autoText = `Wochenbericht ${weekStr}\n\n`;
  autoText += `✅ Erledigte Aufgaben: ${completed.length}\n`;
  members.forEach(m => {
    const count = completed.filter(t => t.assigned_to === m.id).length;
    if (count > 0) autoText += `  · ${m.name}: ${count}\n`;
  });
  autoText += `\n⚠️ Nicht erledigte Aufgaben: ${overdue.length}\n`;
  overdue.forEach(t => {
    const m = members.find(mm => mm.id === t.assigned_to);
    autoText += `  · ${t.title} (${m?.name || "?"}, fällig ${t.due_date})\n`;
  });

  const [text, setText] = useState(autoText);
  const [err, setErr] = useState("");

  async function submit() {
    const { error } = await supabase.from("weekly_reports").insert({
      week_start: formatDate(weekDates[0]),
      week_end: formatDate(weekDates[6]),
      report_text: text,
    });
    if (error) { setErr(error.message); return; }
    onDone();
  }
  return (
    <div>
      <h3 style={styles.modalTitle}>Wochenbericht erstellen</h3>
      <textarea
        style={{ ...styles.input, height: 220, resize: "vertical", fontFamily: "monospace", fontSize: 13 }}
        value={text}
        onChange={e => setText(e.target.value)}
      />
      {err && <p style={styles.error}>{err}</p>}
      <button style={styles.btnPrimary} onClick={submit}>Bericht veröffentlichen</button>
    </div>
  );
}

const styles = {
  app: { minHeight: "100vh", background: "#f9fafb", fontFamily: "'Nunito', sans-serif" },
  loginWrap: { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)" },
  loginCard: { background: "#fff", borderRadius: 20, padding: "40px 36px", width: 340, boxShadow: "0 20px 60px rgba(0,0,0,0.2)", display: "flex", flexDirection: "column", gap: 12 },
  loginLogo: { fontSize: 48, textAlign: "center" },
  loginTitle: { fontSize: 26, fontWeight: 800, textAlign: "center", margin: 0, color: "#1f2937" },
  loginSub: { fontSize: 14, textAlign: "center", color: "#6b7280", margin: 0 },
  header: { background: "#fff", borderBottom: "1px solid #e5e7eb", padding: "12px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", position: "sticky", top: 0, zIndex: 10 },
  headerLogo: { fontSize: 18, fontWeight: 800, color: "#4f46e5" },
  headerRight: { display: "flex", alignItems: "center", gap: 12 },
  headerUser: { fontSize: 14, color: "#374151", fontWeight: 600 },
  memberSelect: { fontSize: 14, padding: "4px 8px", borderRadius: 8, border: "1px solid #d1d5db" },
  nav: { display: "flex", gap: 4, padding: "10px 16px", background: "#fff", borderBottom: "1px solid #e5e7eb" },
  navBtn: { padding: "7px 14px", borderRadius: 10, border: "none", background: "transparent", cursor: "pointer", fontSize: 14, color: "#6b7280", fontWeight: 600, fontFamily: "inherit" },
  navBtnActive: { background: "#ede9fe", color: "#4f46e5" },
  main: { padding: 16, maxWidth: 1100, margin: "0 auto" },
  weekNav: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 },
  weekLabel: { fontSize: 15, fontWeight: 700, color: "#1f2937" },
  weekNavBtn: { padding: "6px 14px", borderRadius: 8, border: "1px solid #d1d5db", background: "#fff", cursor: "pointer", fontSize: 13, fontFamily: "inherit" },
  weekGrid: { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 8 },
  dayCol: { background: "#fff", borderRadius: 12, padding: 10, minHeight: 120, border: "1px solid #e5e7eb" },
  dayColToday: { border: "2px solid #4f46e5", background: "#faf5ff" },
  dayHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  dayName: { fontSize: 12, fontWeight: 800, color: "#6b7280", textTransform: "uppercase" },
  dayDate: { fontSize: 16, fontWeight: 800, color: "#1f2937" },
  noTasks: { fontSize: 12, color: "#d1d5db", textAlign: "center", marginTop: 16 },
  taskCard: { borderRadius: 8, padding: "8px 10px", marginBottom: 6, cursor: "default" },
  taskTop: { display: "flex", justifyContent: "space-between", alignItems: "flex-start" },
  taskTitle: { fontSize: 13, fontWeight: 700, color: "#1f2937", lineHeight: 1.3 },
  taskDesc: { fontSize: 11, color: "#6b7280", margin: "2px 0 0" },
  taskBottom: { display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 },
  taskDate: { fontSize: 11, color: "#9ca3af" },
  section: { maxWidth: 700, margin: "0 auto" },
  sectionTitle: { fontSize: 20, fontWeight: 800, color: "#1f2937", marginBottom: 16 },
  empty: { color: "#9ca3af", textAlign: "center", padding: 32 },
  card: { background: "#fff", borderRadius: 14, padding: 20, marginBottom: 16, border: "1px solid #e5e7eb" },
  cardHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  cardTitle: { fontSize: 16, fontWeight: 800, margin: 0, color: "#1f2937" },
  memberRow: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #f3f4f6" },
  confirmRow: { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginTop: 14 },
  confirmBadge: { display: "inline-block", padding: "3px 10px", borderRadius: 20, fontSize: 12, fontWeight: 700, margin: "2px 4px 2px 0" },
  overlay: { position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100 },
  modalCard: { background: "#fff", borderRadius: 16, padding: 28, width: "92%", maxWidth: 440, position: "relative", maxHeight: "90vh", overflowY: "auto" },
  modalClose: { position: "absolute", top: 12, right: 12, background: "none", border: "none", fontSize: 18, cursor: "pointer", color: "#9ca3af" },
  modalTitle: { fontSize: 18, fontWeight: 800, marginBottom: 16, color: "#1f2937" },
  input: { display: "block", width: "100%", padding: "10px 12px", borderRadius: 10, border: "1px solid #d1d5db", fontSize: 14, fontFamily: "inherit", marginBottom: 10, boxSizing: "border-box" },
  checkLabel: { display: "flex", alignItems: "center", gap: 8, marginBottom: 10, fontSize: 14, cursor: "pointer" },
  btnPrimary: { display: "block", width: "100%", padding: "12px", borderRadius: 10, border: "none", background: "#4f46e5", color: "#fff", fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" },
  btnLogout: { padding: "5px 12px", borderRadius: 8, border: "1px solid #e5e7eb", background: "#fff", cursor: "pointer", fontSize: 13, fontFamily: "inherit" },
  btnSmall: { padding: "6px 14px", borderRadius: 8, border: "none", background: "#4f46e5", color: "#fff", cursor: "pointer", fontSize: 13, fontWeight: 700, fontFamily: "inherit" },
  btnTiny: { padding: "3px 10px", borderRadius: 6, border: "none", background: "#e5e7eb", cursor: "pointer", fontSize: 12, fontFamily: "inherit" },
  error: { color: "#ef4444", fontSize: 13, margin: "0 0 8px" },
  hint: { fontSize: 12, color: "#9ca3af", textAlign: "center" },
};
