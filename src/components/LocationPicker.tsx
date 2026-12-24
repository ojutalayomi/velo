"use client";

import { Loader2, LocateFixed, MapPin, Search } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { Input } from "@/components/ui/input";
import type { PostLocation } from "@/lib/types/type";

export function LocationPicker({
  open,
  onOpenChange,
  onSelect,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (location: PostLocation) => void;
  initial?: PostLocation | null;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    initial?.lat !== undefined && initial?.lng !== undefined
      ? { lat: initial.lat, lng: initial.lng }
      : null
  );
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const [searching, setSearching] = useState(false);
  // null: not searched yet. [] : searched, nothing found.
  const [results, setResults] = useState<PostLocation[] | null>(null);

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError("Location is not supported on this device.");
      return;
    }
    setError("");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async ({ coords: position }) => {
        try {
          const res = await fetch(
            `/api/geocode/reverse?lat=${position.latitude}&lng=${position.longitude}`
          );
          const json = await res.json();
          if (!res.ok) throw new Error(json?.message || "Could not find your place name");
          setName(json.data.name);
          setCoords({ lat: json.data.lat, lng: json.data.lng });
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not find your place name");
        } finally {
          setLocating(false);
        }
      },
      (e) => {
        setLocating(false);
        setError(
          e.code === e.PERMISSION_DENIED
            ? "Location permission was denied. You can type a place instead."
            : "Could not get your location. You can type a place instead."
        );
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 }
    );
  };

  // Runs when asked (button or Enter), not on every key: the lookup service does not allow search-as-you-type.
  const search = async () => {
    const q = name.trim();
    if (q.length < 2) {
      setError("Type at least 2 letters to search.");
      return;
    }
    setError("");
    setSearching(true);
    try {
      const res = await fetch(`/api/geocode/search?q=${encodeURIComponent(q)}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.message || "Could not search right now");
      setResults(json.data as PostLocation[]);
    } catch (e) {
      setResults(null);
      setError(e instanceof Error ? e.message : "Could not search right now");
    } finally {
      setSearching(false);
    }
  };

  const choose = (place: PostLocation) => {
    onSelect({ name: place.name.slice(0, 120), lat: place.lat, lng: place.lng });
    onOpenChange(false);
  };

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onSelect({ name: trimmed.slice(0, 120), ...(coords ?? {}) });
    onOpenChange(false);
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="max-w-md bg-white dark:bg-zinc-950">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Add location</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>Search for a place, or use your current location.</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <div className="space-y-3">
          <div className="flex gap-2">
            <Input
              value={name}
              maxLength={120}
              onChange={(e) => {
                setName(e.target.value);
                setCoords(null); // typed text no longer matches the detected coordinates
                setResults(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void search();
                }
              }}
              placeholder="e.g. Yaba, Lagos"
              aria-label="Place name"
            />
            <Button type="button" variant="outline" onClick={search} disabled={searching} aria-label="Search places">
              {searching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
            </Button>
          </div>
          {results && results.length > 0 && (
            <ul aria-label="Matching places" className="max-h-56 divide-y overflow-y-auto rounded-lg border dark:divide-zinc-800 dark:border-zinc-800">
              {results.map((place) => (
                <li key={`${place.name}-${place.lat}-${place.lng}`}>
                  <button
                    type="button"
                    onClick={() => choose(place)}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    <MapPin size={16} className="shrink-0 text-gray-500" />
                    <span className="min-w-0 flex-1 truncate">{place.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {results && results.length === 0 && (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              No places found. You can still add what you typed.
            </p>
          )}
          <Button type="button" variant="outline" onClick={useCurrentLocation} disabled={locating}>
            {locating ? (
              <Loader2 size={16} className="mr-2 animate-spin" />
            ) : (
              <LocateFixed size={16} className="mr-2" />
            )}
            Use my current location
          </Button>
          {error && <p className="text-sm text-red-500">{error}</p>}
        </div>
        <ResponsiveDialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!name.trim()}
            onClick={submit}
            className="bg-brand text-white hover:bg-brand/90"
          >
            Add location
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
