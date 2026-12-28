import { createServerFn } from "@tanstack/react-start";
import type { Stop } from "@/data/stops";

export const FOOD_DIETS = [
  { id: "gluten-free", label: "Gluten-free" },
  { id: "dairy-free", label: "Dairy-free" },
  { id: "vegetarian", label: "Vegetarian" },
  { id: "vegan", label: "Vegan" },
  { id: "nut-free", label: "Nut-free" },
] as const;

export const DIET_OPTIONS = [...FOOD_DIETS, { id: "halal", label: "Halal" }] as const;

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
  path: { lat: number; lon: number }[];
  line: { lat: number; lon: number }[];
  stops: Stop[];
};

export type TripRequest = {
  startText: string;
  destText: string;
  startPoint?: { lat: number; lon: number } | null;
  diets: DietId[];
  needs: string[];
};

export const findPlace = createServerFn({ method: "POST" })
  .validator((input: { query?: string }) => ({
    query: typeof input?.query === "string" ? input.query.trim().slice(0, 120) : "",
  }))
  .handler(async ({ data }) => {
    const { geocodePlace } = await import("./trip-plan.server.ts");
    return geocodePlace(data.query);
  });

export const checkWeather = createServerFn({ method: "POST" })
  .validator((input: { lat?: number; lon?: number; label?: string }) => {
    const lat = typeof input?.lat === "number" && Number.isFinite(input.lat) ? input.lat : 43.7;
    const lon = typeof input?.lon === "number" && Number.isFinite(input.lon) ? input.lon : -79.4;
    return { lat, lon, label: typeof input?.label === "string" && input.label.trim() ? input.label.trim() : "Near the map" };
  })
  .handler(async ({ data }): Promise<TripConditions> => {
    const { roadConditions } = await import("./trip-plan.server.ts");
    return roadConditions({ lat: data.lat, lon: data.lon, label: data.label }, null);
  });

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
