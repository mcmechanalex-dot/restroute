import { createServerFn } from "@tanstack/react-start";

export type StopCheck = { stopId: string; clean: boolean; at: string };

export const listStopChecks = createServerFn({ method: "POST" })
  .validator((input: { ids?: string[] }) => {
    const ids = Array.isArray(input?.ids) ? input.ids.filter((id) => typeof id === "string").slice(0, 60) : [];
    return { ids };
  })
  .handler(async ({ data }): Promise<StopCheck[]> => {
    const { listLatestChecks } = await import("./stop-checks.server");
    return listLatestChecks(data.ids);
  });

export const saveStopCheck = createServerFn({ method: "POST" })
  .validator((input: { stopId?: string; clean?: boolean }) => {
    const stopId = String(input?.stopId || "").trim().slice(0, 80);
    if (!stopId) throw new Error("A stop is required");
    return { stopId, clean: input?.clean === true };
  })
  .handler(async ({ data }): Promise<StopCheck> => {
    const { saveLatestCheck } = await import("./stop-checks.server");
    return saveLatestCheck(data.stopId, data.clean);
  });
