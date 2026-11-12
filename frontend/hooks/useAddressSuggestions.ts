"use client";

import { useState, useEffect, useCallback } from "react";
import {
  searchLocationSuggestions,
  LocationSuggestion,
} from "@/components/dashboard/map/services/geocodingService";

export function useAddressSuggestions(query: string) {
  const [results, setResults] = useState<{
    query: string;
    items: LocationSuggestion[];
  }>({ query: "", items: [] });
  const [isSearching, setIsSearching] = useState(false);

  const trimmedQuery = query.trim();

  useEffect(() => {
    if (trimmedQuery.length < 3) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      const items = await searchLocationSuggestions(query);
      if (!cancelled) {
        setResults({ query, items });
        setIsSearching(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, trimmedQuery]);

  const clearSuggestions = useCallback(() => {
    setResults({ query: "", items: [] });
  }, []);

  const suggestions =
    trimmedQuery.length >= 3 && results.query === query ? results.items : [];

  return {
    suggestions,
    isSearching: trimmedQuery.length >= 3 && isSearching,
    clearSuggestions,
  };
}
