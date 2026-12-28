import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

type Action = "approve" | "reject";

export function useReviewAction() {
  const locked = useRef(false);
  const [pending, setPending] = useState<Action | null>(null);
  const [, startTransition] = useTransition();

  async function run(action: Action, request: () => Promise<boolean>, onSuccess: () => void) {
    if (locked.current || pending) return;
    locked.current = true;
    setPending(action);
    try {
      if (!await request()) {
        setPending(null);
        return;
      }
      startTransition(() => {
        onSuccess();
        setPending(null);
      });
    } catch {
      toast.error("Could not confirm the result. Refresh to check the status before retrying.");
      setPending(null);
    } finally {
      locked.current = false;
    }
  }

  return { pending, run };
}
