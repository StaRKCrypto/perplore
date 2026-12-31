/**
 * PerpLore Meko Context Engine Adapter
 * Connects to Meko MCP (Streamable HTTP) and Meko REST API.
 * Never logs or exposes MEKO_API_KEY. Always sends User-Agent header.
 */

export interface MekoConfig {
  apiKey: string;
  datapackId: string;
  mcpUrl?: string;
  restUrl?: string;
}

export interface MekoCallMetric {
  tool: string;
  durationMs: number;
  ok: boolean;
  error?: string;
}

const DEFAULT_MCP_URL = "https://mcp.mekodata.ai/mcp";
const DEFAULT_REST_URL = "https://api.mekodata.ai/api/v1";
const USER_AGENT = "perplore/1.0 (+https://perplore.stark-bot.com)";

export class MekoClient {
  private apiKey: string;
  public readonly datapackId: string;
  private mcpUrl: string;
  private restUrl: string;
  private rpcId = 1;
  public metrics: MekoCallMetric[] = [];

  constructor(cfg: MekoConfig) {
    if (!cfg.apiKey) throw new Error("MEKO_API_KEY is not configured");
    if (!cfg.datapackId) throw new Error("MEKO_DATAPACK_ID is not configured");
    this.apiKey = cfg.apiKey;
    this.datapackId = cfg.datapackId;
    this.mcpUrl = cfg.mcpUrl || DEFAULT_MCP_URL;
    this.restUrl = cfg.restUrl || DEFAULT_REST_URL;
  }

  private parseSseOrJson(raw: string): any {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      return JSON.parse(trimmed);
    }
    // Parse SSE lines: collect last data: JSON frame
    const lines = trimmed.split(/\r?\n/);
    let lastData: any = null;
    for (const line of lines) {
      if (line.startsWith("data:")) {
        const payload = line.slice(5).trim();
        if (payload && payload !== "[DONE]") {
          try {
            lastData = JSON.parse(payload);
          } catch {
            // ignore non-JSON keepalive
          }
        }
      }
    }
    return lastData;
  }

  async callTool<T = any>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const t0 = Date.now();
    const id = this.rpcId++;
    const payload = {
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name,
        arguments: {
          datapack_id: this.datapackId,
          ...args,
        },
      },
    };

    try {
      const res = await fetch(this.mcpUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "User-Agent": USER_AGENT,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(25_000),
      });

      const raw = await res.text();
      if (!res.ok) {
        throw new Error(`Meko MCP HTTP ${res.status}: ${raw.slice(0, 240)}`);
      }

      const parsed = this.parseSseOrJson(raw);
      if (!parsed) throw new Error(`Meko MCP empty response for ${name}`);
      if (parsed.error) {
        throw new Error(`Meko MCP error (${name}): ${parsed.error.message || JSON.stringify(parsed.error)}`);
      }

      const result = parsed.result;
      if (result?.isError) {
        const errText = result?.content?.[0]?.text || JSON.stringify(result);
        throw new Error(`Meko tool error (${name}): ${errText}`);
      }

      // Extract structuredContent or JSON text content
      let out: any = result?.structuredContent ?? null;
      if (out === null && Array.isArray(result?.content)) {
        const txt = result.content
          .filter((c: any) => c.type === "text")
          .map((c: any) => c.text)
          .join("\n");
        try {
          out = JSON.parse(txt);
        } catch {
          out = { text: txt };
        }
      }

      this.metrics.push({ tool: name, durationMs: Date.now() - t0, ok: true });
      return out as T;
    } catch (err: any) {
      this.metrics.push({
        tool: name,
        durationMs: Date.now() - t0,
        ok: false,
        error: err?.message || String(err),
      });
      throw err;
    }
  }

  async restGet<T = any>(path: string): Promise<T> {
    const res = await fetch(`${this.restUrl}${path}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(20_000),
    });
    const raw = await res.text();
    if (!res.ok) {
      throw new Error(`Meko REST ${path} HTTP ${res.status}: ${raw.slice(0, 200)}`);
    }
    return JSON.parse(raw) as T;
  }

  // ---- High-level Meko operations ----

  async getDatapackInfo() {
    const list = await this.restGet<{ data: any[] }>("/datapacks");
    return (list.data || []).find((d) => d.datapack_id === this.datapackId) || list.data?.[0] || null;
  }

  async conversationCreate(input: {
    agentId: string;
    runId: string;
    sessionId: string;
    title: string;
    metadata?: Record<string, unknown>;
  }) {
    return this.callTool("conversation_create", {
      agent_id: input.agentId,
      run_id: input.runId,
      session_id: input.sessionId,
      title: input.title,
      metadata: input.metadata ? JSON.stringify(input.metadata) : undefined,
    });
  }

  async conversationAddMessage(input: {
    conversationId: string;
    agentId: string;
    input: string;
    output: string;
    reasoning?: string;
    plan?: string;
    metadata?: Record<string, unknown>;
    seed?: string;
  }) {
    return this.callTool("conversation_add_message", {
      conversation_id: input.conversationId,
      agent_id: input.agentId,
      input: input.input,
      output: input.output,
      reasoning: input.reasoning,
      plan: input.plan ? [input.plan] : undefined,
      metadata: input.metadata ? JSON.stringify(input.metadata) : undefined,
      seed: input.seed,
    });
  }

  async conversationList(agentId?: string, limit = 30) {
    const args: Record<string, unknown> = { limit };
    if (agentId) args.agent_id = agentId;
    return this.callTool("conversation_list", args);
  }

  async contextSearch(input: {
    conversationId: string;
    agentId: string;
    query: string;
    limit?: number;
  }) {
    return this.callTool("context_search", {
      conversation_id: input.conversationId,
      agent_id: input.agentId,
      query: input.query,
      limit: input.limit ?? 10,
    });
  }

  async memoryAdd(input: {
    conversationId: string;
    agentId: string;
    runId?: string;
    text: string;
    metadata?: Record<string, unknown>;
  }) {
    return this.callTool("memory_add", {
      conversation_id: input.conversationId,
      agent_id: input.agentId,
      run_id: input.runId,
      text: input.text,
      metadata: input.metadata ? JSON.stringify(input.metadata) : undefined,
    });
  }

  async memoryUpdate(input: {
    conversationId: string;
    agentId: string;
    memoryId: string;
    text: string;
  }) {
    return this.callTool("memory_update", {
      conversation_id: input.conversationId,
      agent_id: input.agentId,
      memory_id: input.memoryId,
      text: input.text,
    });
  }

  async memoryPromote(input: {
    conversationId: string;
    agentId: string;
    memoryIds: string[];
  }) {
    return this.callTool("memory_promote", {
      conversation_id: input.conversationId,
      agent_id: input.agentId,
      memory_ids: input.memoryIds,
    });
  }

  async memoryDelete(input: {
    conversationId: string;
    agentId: string;
    memoryId: string;
  }) {
    return this.callTool("memory_delete_by_id", {
      conversation_id: input.conversationId,
      agent_id: input.agentId,
      memory_id: input.memoryId,
    });
  }

  async memorySearch(input: {
    conversationId: string;
    agentId: string;
    query: string;
    limit?: number;
  }) {
    return this.callTool("memory_search", {
      conversation_id: input.conversationId,
      agent_id: input.agentId,
      query: input.query,
      limit: input.limit ?? 12,
    });
  }

  async memoryGetAll(input: {
    conversationId: string;
    agentId?: string;
    pageSize?: number;
    page?: number;
    promoted?: boolean;
  }) {
    const args: Record<string, unknown> = {
      conversation_id: input.conversationId,
      page_size: input.pageSize ?? 50,
    };
    if (input.page !== undefined) args.page = input.page;
    if (input.agentId) args.agent_id = input.agentId;
    if (input.promoted !== undefined) args.promoted = input.promoted;
    return this.callTool("memory_get_all", args);
  }

  async artifactPut(input: {
    conversationId: string;
    agentId: string;
    filename: string;
    contentType: string;
    contentText: string;
  }) {
    const bytes = new TextEncoder().encode(input.contentText);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const contentBase64 = btoa(binary);
    return this.callTool("artifact_put", {
      conversation_id: input.conversationId,
      agent_id: input.agentId,
      filename: input.filename,
      content_type: input.contentType,
      content_base64: contentBase64,
    });
  }

  async artifactGet(input: {
    conversationId: string;
    agentId: string;
    contentHash: string;
  }) {
    return this.callTool("artifact_get", {
      conversation_id: input.conversationId,
      agent_id: input.agentId,
      content_hash: input.contentHash,
    });
  }

  async trackTokenUsage(input: {
    conversationId: string;
    name: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    messageId?: string;
  }) {
    return this.callTool("track_token_usage", {
      conversation_id: input.conversationId,
      name: input.name,
      model: input.model,
      input_tokens: input.inputTokens,
      output_tokens: input.outputTokens,
      total_tokens: input.totalTokens,
      message_id: input.messageId,
    });
  }

  async listArtifactsRest() {
    const items: any[] = [];
    for (let page = 1; page <= 10; page++) {
      const raw = await this.restGet<any>(`/datapacks/${this.datapackId}/artifacts?page=${page}&page_size=200`);
      const batch = Array.isArray(raw?.data?.items) ? raw.data.items : Array.isArray(raw?.data) ? raw.data : Array.isArray(raw) ? raw : [];
      items.push(...batch);
      if (!raw?.data?.has_more || batch.length === 0) break;
    }
    return { data: { items } };
  }

  async getArtifactRest(contentHash: string) {
    return this.restGet<any>(`/datapacks/${this.datapackId}/artifacts/${encodeURIComponent(contentHash)}`);
  }

  async getSearchQualityRest() {
    try {
      return await this.restGet<any>(`/datapacks/${this.datapackId}/search-quality`);
    } catch {
      return null;
    }
  }

  async getTokenSavingsRest() {
    try {
      return await this.restGet<any>(`/datapacks/${this.datapackId}/token-savings`);
    } catch {
      return null;
    }
  }

  async getMetricsRest() {
    try {
      return await this.restGet<any>(`/datapacks/${this.datapackId}/metrics`);
    } catch {
      return null;
    }
  }

  async selfLearningStatus() {
    try {
      return await this.callTool("selflearning_status", { last: 10 });
    } catch {
      return null;
    }
  }
}
