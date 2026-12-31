import React, { useState } from "react";
import { adminFetch, getAdminToken, setAdminToken } from "../lib/admin";
import type { MemoryItem } from "../types";
import { Award, Edit3, Plus, RefreshCw, Search, Trash2, Check, X } from "lucide-react";
import { fmtTimeLocal } from "../lib/format";

interface Props {
  memories: MemoryItem[];
  datapack: any;
  loading: boolean;
  onRefresh: (query?: string) => void;
  onAddRule: (account: string, coin: string, ruleText: string) => Promise<void>;
  onUpdateMemory: (id: string, text: string) => Promise<void>;
  onPromoteMemory: (id: string) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  defaultAccount: string;
  defaultCoin: string;
}

export const MemoryView: React.FC<Props> = ({
  memories,
  datapack,
  loading,
  onRefresh,
  onAddRule,
  onUpdateMemory,
  onPromoteMemory,
  onDeleteMemory,
  defaultAccount,
  defaultCoin,
}) => {
  const [query, setQuery] = useState("");
  const [filterAgent, setFilterAgent] = useState<string>("all");
  const [ruleText, setRuleText] = useState("");
  const [savingRule, setSavingRule] = useState(false);
  const [isAdmin, setIsAdmin] = useState(() => Boolean(getAdminToken()));
  const [showAdmin, setShowAdmin] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [adminError, setAdminError] = useState("");
  const [checkingAdmin, setCheckingAdmin] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");

  const filtered = memories.filter((m) => {
    if (filterAgent === "all") return true;
    const writer = (m.agentId || m.agent_id || m.metadata?.writer || "").toLowerCase();
    return writer.includes(filterAgent);
  });

  function lockAdmin() {
    setAdminToken("");
    setIsAdmin(false);
    setEditingId(null);
    setShowAdmin(false);
    setTokenInput("");
  }

  async function handleAdminUnlock(e: React.FormEvent) {
    e.preventDefault();
    const token = tokenInput.trim();
    if (!token) return;
    setCheckingAdmin(true);
    setAdminError("");
    try {
      setAdminToken(token);
      const res = await adminFetch("/api/admin/check", { method: "POST" });
      if (!res.ok) throw new Error("Admin token was not accepted.");
      setIsAdmin(true);
      setShowAdmin(false);
      setTokenInput("");
    } catch {
      setAdminToken("");
      setIsAdmin(false);
      setAdminError("Could not unlock admin access. Check the token and try again.");
    } finally {
      setCheckingAdmin(false);
    }
  }

  async function handleSaveRule(e: React.FormEvent) {
    e.preventDefault();
    if (!ruleText.trim()) return;
    setSavingRule(true);
    try {
      await onAddRule(defaultAccount || "owner", defaultCoin || "SOL", ruleText.trim());
      setRuleText("");
    } finally {
      setSavingRule(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1360px] space-y-4 p-4">
      {/* Datapack Stats Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="panel-card rounded-xl p-3.5">
          <div className="text-[11px] text-zinc-400">Memory storage</div>
          <div className="mt-1 font-display text-sm font-semibold text-white truncate">
            Shared Meko memory
          </div>
          <div className="text-[10px] text-zinc-500">Scout, Journal & Coach</div>
        </div>
        <div className="panel-card rounded-xl p-3.5">
          <div className="text-[11px] text-zinc-400">Shared Memories</div>
          <div className="mt-1 font-mono-num text-xl font-bold text-[#C8FF00]">
            {datapack?.memory_count ?? memories.length}
          </div>
        </div>
        <div className="panel-card rounded-xl p-3.5">
          <div className="text-[11px] text-zinc-400">Knowledge Base Docs</div>
          <div className="mt-1 font-mono-num text-xl font-bold text-sky-300">
            {datapack?.knowledge_count ?? 0}
          </div>
        </div>
        <div className="panel-card rounded-xl p-3.5">
          <div className="text-[11px] text-zinc-400">Promoted lessons</div>
          <div className="mt-1 font-mono-num text-xl font-bold text-amber-300">
            {datapack?.collective_memory_count ?? 0}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-3 text-xs text-zinc-400">
        <span>
          {isAdmin
            ? "Admin access enabled for this browser tab."
            : "This public memory is shared by all visitors. Editing existing memories is restricted to the site owner. New reviews still save their own memories here."}
        </span>
        {isAdmin ? (
          <button type="button" onClick={lockAdmin} className="text-zinc-300 underline hover:text-white">
            Lock admin access
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowAdmin(!showAdmin)}
            className="text-zinc-300 underline hover:text-white"
          >
            Admin access
          </button>
        )}
        {!isAdmin && showAdmin && (
          <form onSubmit={handleAdminUnlock} className="flex w-full flex-wrap items-center gap-2">
            <input
              type="password"
              aria-label="Admin token"
              autoComplete="off"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Admin token"
              className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#08090B] px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={checkingAdmin || !tokenInput.trim()}
              className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white disabled:opacity-50"
            >
              {checkingAdmin ? "Checking…" : "Unlock"}
            </button>
            {adminError && <span role="alert" className="w-full text-rose-300">{adminError}</span>}
          </form>
        )}
      </div>

      {/* Add Trader Rule Form */}
      {isAdmin && (
      <form onSubmit={handleSaveRule} className="panel-card flex flex-col gap-2 rounded-2xl p-4 sm:flex-row sm:items-center">
        <input
          type="text"
          value={ruleText}
          onChange={(e) => setRuleText(e.target.value)}
          placeholder='Teach Journal a persistent rule (e.g. "Never hold longs when annualized funding exceeds 30%")'
          className="flex-1 rounded-xl border border-white/10 bg-[#08090B] px-3.5 py-2 text-xs text-white placeholder-zinc-500 focus:border-[#C8FF00]/60 focus:outline-none"
        />
        <button
          type="submit"
          disabled={savingRule || !ruleText.trim()}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-[#C8FF00] px-4 py-2 text-xs font-semibold text-black hover:bg-[#d8ff4d] disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          {savingRule ? "Saving to Meko…" : "Save Rule to Meko"}
        </button>
      </form>

      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onRefresh(query)}
            aria-label="Search memories"
            placeholder="Search what Scout, Journal & Coach remember…"
            className="w-full rounded-xl border border-white/10 bg-[#0E1015] py-2 pl-9 pr-3 text-xs text-white placeholder-zinc-500 focus:border-amber-400/50 focus:outline-none"
          />
        </div>
        <button
          onClick={() => onRefresh(query)}
          className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-zinc-200 hover:bg-white/[0.08]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Search
        </button>
        {(["all", "scout", "journal", "coach"] as const).map((ag) => (
          <button
            key={ag}
            onClick={() => setFilterAgent(ag)}
            className={`rounded-xl border px-3 py-2 text-xs capitalize transition ${
              filterAgent === ag
                ? "border-[#C8FF00]/60 bg-[#C8FF00]/10 text-[#C8FF00]"
                : "border-white/10 bg-white/[0.02] text-zinc-400 hover:text-white"
            }`}
          >
            {ag}
          </button>
        ))}
      </div>

      {/* Memory Cards */}
      <div className="grid gap-3 md:grid-cols-2">
        {filtered.length === 0 ? (
          <div className="panel-card col-span-full rounded-2xl p-8 text-center text-xs text-zinc-400">
            {loading ? "Loading memories…" : "No memories match this search or filter."}
          </div>
        ) : (
          filtered.map((m) => {
            const id = m.id || m.memory_id || "";
            const text = m.text || m.memory || m.data || "";
            const writer = m.agentId || m.agent_id || m.metadata?.writer || "meko";
            const isEditing = editingId === id;

            return (
              <div key={id} className="panel-card flex flex-col justify-between rounded-xl p-4">
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono-num text-[10px] ${
                          writer.includes("scout")
                            ? "bg-sky-500/15 text-sky-300"
                            : writer.includes("journal")
                              ? "bg-violet-500/15 text-violet-300"
                              : "bg-[#C8FF00]/15 text-[#C8FF00]"
                        }`}
                      >
                        {writer === "perplore-scout" ? "Scout" : writer === "perplore-journal" ? "Journal" : writer === "perplore-coach" ? "Coach" : writer}
                      </span>
                      {m.metadata?.kind && (
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono-num text-[10px] text-zinc-300">
                          {m.metadata.kind}
                        </span>
                      )}
                      {m.promoted && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono-num text-[10px] text-amber-300">
                          PROMOTED
                        </span>
                      )}
                    </div>
                    <span className="font-mono-num text-[10px] text-zinc-500">{fmtTimeLocal(m.createdAt || m.created_at)}</span>
                  </div>

                  {isAdmin && isEditing ? (
                    <div className="space-y-2">
                      <textarea
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        rows={3}
                        className="w-full rounded-lg border border-white/15 bg-black/50 p-2 text-xs text-white focus:border-[#C8FF00]/60 focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={async () => {
                            await onUpdateMemory(id, editDraft);
                            setEditingId(null);
                          }}
                          className="flex items-center gap-1 rounded-lg bg-[#C8FF00] px-2.5 py-1 text-[11px] font-semibold text-black"
                        >
                          <Check className="h-3 w-3" /> Save Update
                        </button>
                        <button
                          onClick={() => setEditingId(null)}
                          className="flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-zinc-300"
                        >
                          <X className="h-3 w-3" /> Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed text-zinc-200">{text}</p>
                  )}
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[10px] text-zinc-500">
                  <span className="font-mono-num" title={id}>ID: {id.length > 14 ? id.slice(0, 8) + "…" + id.slice(-4) : id}</span>
{isAdmin && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setEditingId(id);
                        setEditDraft(text);
                      }}
                      className="flex items-center gap-1 text-zinc-400 hover:text-white"
                      title="Correct / update memory (memory_update)"
                    >
                      <Edit3 className="h-3 w-3" /> Edit
                    </button>
                    {!m.promoted && (
                      <button
                        onClick={() => onPromoteMemory(id)}
                        className="flex items-center gap-1 text-amber-400/80 hover:text-amber-300"
                        title="Promote to collective memory (memory_promote)"
                      >
                        <Award className="h-3 w-3" /> Promote
                      </button>
                    )}
                    <button
                      onClick={() => onDeleteMemory(id)}
                      className="flex items-center gap-1 text-rose-400/75 hover:text-rose-300"
                      title="Delete memory (memory_delete_by_id)"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
)}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
