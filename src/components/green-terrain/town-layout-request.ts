/** Lightweight transport shared by the public page and viewer. No cached or editor state. */
type TownLayoutPayload = {
  ok?: boolean;
  missing?: boolean;
  error?: string;
  layout?: unknown;
  revision?: number;
  preview?: boolean;
};

export type TownLayoutRequest = Promise<{ responseOk: boolean; data: TownLayoutPayload }>;

export async function fetchTownLayout(signal: AbortSignal): TownLayoutRequest {
  const response=await fetch('/api/troo-world/green-terrain-layout',{cache:'no-store',signal});
  const data=await response.json() as TownLayoutPayload;
  return {responseOk:response.ok,data};
}

export function startTownLayoutRequest(signal: AbortSignal): TownLayoutRequest {
  const request=fetchTownLayout(signal);
  // The viewer chunk may not have arrived yet when the request fails.
  // Mark the rejection handled now; the viewer still receives the original failure.
  void request.catch(()=>{});
  return request;
}
