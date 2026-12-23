// Import with AI: POST /functions/v1/import-fitven. The contract (requests,
// responses, error codes, the limits) is docs/AI-IMPORT.md; the flow is in
// ./import.ts, which has no Deno in it so scripts/test-ai-import-edge.js can
// run it. This file is only the glue - the same glue as ask-fitven's.
//
// Deployed with verify_jwt on (supabase/config.toml), and it verifies the JWT
// again itself: the person is whoever auth.getUser() says.
//
// Two rules this file keeps, and a test reads the source to check them:
//   - The data client is made from the anon key and the caller's Authorization
//     header, so every database call runs as the caller: the consent, the
//     count, and the catalog's exercise names for the prompt.
//   - The service-role key is used in exactly one place, serviceRpc below, and
//     only for the three functions it names: giving back an import that gave
//     nothing, reserving what an import may cost, and setting that to what it
//     did cost. None of them reads a person's data.
// And one for the log: logEvent below is the only console call in this folder,
// and it can only write the fields it names - never the text, the file, the
// address of a page or what the model found in it.
import { createClient } from "npm:@supabase/supabase-js@2";
import { dispatch, TIER } from "./import.ts";
import type { LogFields } from "./import.ts";
import type { RpcFn } from "../ask-fitven/anthropic.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status: number, requestId: string) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "x-request-id": requestId,
    },
  });
}

// The one place anything is logged. Each field is copied by name, so a caller
// cannot add the text, the file or the result to it.
function logEvent(fields: LogFields) {
  console.log(
    JSON.stringify({
      fn: "import-fitven",
      requestId: fields.requestId,
      event: fields.event,
      inputKind: fields.inputKind,
      kind: fields.kind,
      inputTokens: fields.inputTokens,
      outputTokens: fields.outputTokens,
      status: fields.status,
      errorKind: fields.errorKind,
    })
  );
}

// "public.ai_get_consent" -> client.rpc("ai_get_consent", args). Only public.
function makeRpc(client: ReturnType<typeof createClient>): RpcFn {
  return async (name, args) => {
    if (!name.startsWith("public.")) {
      throw new Error("Unknown schema");
    }

    const { data, error } = await client.rpc(name.slice("public.".length), args ?? {});

    return { data, error };
  };
}

// The catalog's names, read as the caller - the same rows the app downloads.
async function readCatalogNames(client: ReturnType<typeof createClient>): Promise<string[]> {
  const { data, error } = await client.from("Exercise").select("name").order("name").limit(2000);

  if (error || !Array.isArray(data)) {
    return [];
  }

  return data.map((row) => (row as { name?: unknown }).name).filter((name): name is string => typeof name === "string");
}

// Every address a name has, for link.ts to check. Fails when it cannot look:
// then the page is not opened. "No such record" is an answer - most names have
// no IPv6 address.
async function resolveHost(host: string): Promise<string[]> {
  const look = async (type: "A" | "AAAA") => {
    try {
      return await Deno.resolveDns(host, type);
    } catch (error) {
      if (error instanceof Deno.errors.NotFound) {
        return [];
      }

      throw error;
    }
  };

  return (await Promise.all([look("A"), look("AAAA")])).flat();
}

// The one use of the service-role key.
async function serviceRpc(
  name: "ai_refund_question" | "ai_import_reserve" | "ai_import_settle",
  args: Record<string, unknown>
): Promise<unknown> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!url || !key) {
    throw new Error("No service role configured");
  }

  const service = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await service.rpc(name, args);

  if (error) {
    throw new Error("Service call failed");
  }

  return data;
}

Deno.serve(async (req) => {
  const requestId = crypto.randomUUID();

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405, requestId);
  }

  try {
    let body: unknown;

    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: "bad_request" }, 400, requestId);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonResponse({ error: "bad_request" }, 400, requestId);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

    if (!supabaseUrl || !anonKey) {
      logEvent({ requestId, event: "config", status: 500, errorKind: "no_supabase_env" });

      return jsonResponse({ error: "error" }, 500, requestId);
    }

    const authorization = req.headers.get("Authorization") ?? "";
    const token = authorization.match(/^Bearer\s+(\S+)$/i)?.[1];

    if (!token) {
      return jsonResponse({ error: "unauthorized" }, 401, requestId);
    }

    const client = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await client.auth.getUser(token);
    const userId = auth?.user?.id;

    if (authError || !userId) {
      return jsonResponse({ error: "unauthorized" }, 401, requestId);
    }

    const reply = await dispatch(
      {
        requestId,
        rpc: makeRpc(client),
        refund: async () => {
          await serviceRpc("ai_refund_question", { p_user: userId, p_tier: TIER });
        },
        reserve: async () => {
          const id = await serviceRpc("ai_import_reserve", { p_user: userId });

          return typeof id === "string" ? id : null;
        },
        settle: async (id, cost) => {
          await serviceRpc("ai_import_settle", { p_id: id, p_cost: cost });
        },
        fetchFn: (url, init) => fetch(url, init),
        link: { fetchFn: (url, init) => fetch(url, init), resolve: resolveHost },
        env: (name) => Deno.env.get(name),
        now: () => Date.now(),
        log: logEvent,
        catalog: () => readCatalogNames(client),
      },
      body as Record<string, unknown>
    );

    return jsonResponse(reply.body, reply.status, requestId);
  } catch {
    // Only the fact is logged, never the error: it could hold anything.
    logEvent({ requestId, event: "unhandled", status: 500, errorKind: "internal" });

    return jsonResponse({ error: "error" }, 500, requestId);
  }
});
