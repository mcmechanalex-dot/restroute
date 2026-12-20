import { createServerFn } from "@tanstack/react-start";
import type { Stop } from "@/data/stops";

export const DIET_OPTIONS = [
  { id: "gluten-free", label: "Gluten-free" },
  { id: "vegan", label: "Vegan" },
  { id: "vegetarian", label: "Vegetarian" },
  { id: "dairy-free", label: "Dairy-free" },
  { id: "halal", label: "Halal" },
  { id: "nut-free", label: "Nut-free" },
] as const;

export type DietId = (typeof DIET_OPTIONS)[number]["id"];

export type TripIdea = {
  id: string;
  title: string;
  why: string;
  stops: Stop[];
};

export type TripConditions = {
  summary: string;
  places: { name: string; detail: string }[];
  alerts: string[];
  traffic: string[];
};

export type TripPlan = {
  assumptions: string[];
  ideas: TripIdea[];
  conditions: TripConditions;
  line: { lat: number; lon: number }[];
};

export type TripRequest = {
  startText: string;
  destText: string;
  startPoint?: { lat: number; lon: number } | null;
  diets: DietId[];
  needs: string[];
};

export const planTrip = createServerFn({ method: "POST" })
  .validator((input: TripRequest) => {
    const diets = Array.isArray(input?.diets) ? input.diets.filter((item) => DIET_OPTIONS.some((diet) => diet.id === item)) : [];
    const needs = Array.isArray(input?.needs) ? input.needs.filter((item) => typeof item === "string").slice(0, 4) : [];
    return {
      startText: typeof input?.startText === "string" ? input.startText.trim() : "",
      destText: typeof input?.destText === "string" ? input.destText.trim() : "",
      startPoint:
        input?.startPoint && typeof input.startPoint.lat === "number" && typeof input.startPoint.lon === "number"
          ? input.startPoint
          : null,
      diets,
      needs,
    };
  })
  .handler(async ({ data }): Promise<TripPlan> => {
    const { buildTripPlan } = await import("./trip-plan.server.ts");
    return buildTripPlan(data);
  });
