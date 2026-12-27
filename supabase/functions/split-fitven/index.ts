// Split recognition: POST /functions/v1/split-fitven. The contract is
// docs/AI-SPLIT.md; the flow is in ./split.ts, which has no Deno in it. This
// file is only the glue - the same glue as ask-fitven's.
//
// Deployed with verify_jwt on (supabase/config.toml), and it verifies the JWT
// again itself: the person is whoever auth.getUser() says.
//
// The data client is made from the anon key and the caller's Authorization
// header. The service-role key is used in one place, finishSplit below, to
// write down what a call cost and give back a use that gave no answer. The
// person's workouts are not read from the database: the app sends them. And
// logEvent is the only console call here; it can only write what it names.
import { createClient } from "npm:@supabase/supabase-js@2";
import { dispatch } from "./split.ts";
import type { LogFields } from "./split.ts";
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

function logEvent(fields: LogFields) {
  console.log(
    JSON.stringify({
      fn: "split-fitven",
      requestId: fields.requestId,
      event: fields.event,
      model: fields.model,
      inputTokens: fields.inputTokens,
      outputTokens: fields.outputTokens,
      status: fields.status,
      errorKind: fields.errorKind,
    })
  );
}

// "public.ai_get_consent" -> client.rpc("ai_get_consent"). Only public.
function makeRpc(client: ReturnType<typeof createClient>): RpcFn {
  return async (name, args) => {
    if (!name.startsWith("public.")) {
      throw new Error("Unknown schema");
    }

    const { data, error } = await client.rpc(name.slice("public.".length), args ?? {});

    return { data, error };
  };
}

// The one use of the service-role key.
async function finishSplit(userId: string, month: string, cost: number, giveBack: boolean) {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!url || !key) {
    throw new Error("No service role configured");
  }

  const service = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await service.rpc("ai_split_finish", {
    p_user: userId,
    p_month: `${month}-01`,
    p_cost: cost,
    p_give_back: giveBack,
  });

  if (error) {
    throw new Error("Finish failed");
  }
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
        finish: (month, cost, giveBack) => finishSplit(userId, month, cost, giveBack),
        fetchFn: (url, init) => fetch(url, init),
        env: (name) => Deno.env.get(name),
        now: () => Date.now(),
        log: logEvent,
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
