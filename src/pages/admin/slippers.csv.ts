import { env } from "cloudflare:workers";
import { buildSlipperCsv } from "@/lib/admin/csv";
import { selectAdminStore } from "@/lib/admin/store";
import { readStoreName } from "@/lib/store-name";
export const prerender = false;
export async function GET() {
  return buildSlipperCsv(
    selectAdminStore(
      readStoreName((env as Record<string, unknown>).RSVP_STORE),
      (env as Record<string, unknown>).DB as never,
    ),
  );
}
