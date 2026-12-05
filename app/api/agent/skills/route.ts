import { NextResponse } from "next/server";
import {
  KPI_DEFINITIONS,
  SKILLS,
  STOP_RULES,
} from "../../../../lib/skills/definitions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Expose the single-source-of-truth Skill registry, KPI dictionary, and stop/continue rules.
 */
export async function GET() {
  return NextResponse.json(
    {
      skills: SKILLS,
      kpiDefinitions: KPI_DEFINITIONS,
      stopRules: STOP_RULES,
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
