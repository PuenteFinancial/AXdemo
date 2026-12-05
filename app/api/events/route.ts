import { listEvents, storageMode } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ storage: storageMode(), events: await listEvents() }, { headers: { "cache-control": "no-store" } });
}
