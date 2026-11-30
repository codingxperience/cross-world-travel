import { useEffect, useState } from "react";
import { api } from "@/mobile/api";

export type ApprovalRules = {
  minAge: number;
  earliestBirth: string;
  latestAdultBirth: string;
  earliestChildBirth: string;
  earliestTravel: string;
  latestTravel: string;
  minDocumentEdge: number;
  passportPatterns: Record<string, string>;
  defaultPassportPattern: string;
};

export function useApprovalCountries(enabled = true) {
  const [data, setData] = useState<{ countries: string[]; rules: ApprovalRules | null } | null>(null),
    [failed, setFailed] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setData(null);
    setFailed(false);
    if (import.meta.env.MODE === "showcase") {
      setData({ countries: [], rules: null });
      return;
    }
    api<{ countries: string[]; rules: ApprovalRules }>("approval-countries")
      .then((result) => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt, enabled]);
  return { countries: data?.countries ?? null, rules: data?.rules ?? null, failed, retry: () => retry((n) => n + 1) };
}
