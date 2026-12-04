"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { LOCALES, type Locale } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { useCopy } from "@/ui/CopyProvider";
import { Field, Select } from "@/ui/Field";
import { pageStyles as styles } from "@/ui/Page";
import { showToast } from "@/ui/ToastHost";
import { saveLanguageAction, type LanguageState } from "./actions";

/** Settings → Workspace → Language: the app's words, and its date and number formats. */
export function LanguageForm({ initial }: { initial: Locale }) {
  const { copy } = useCopy();
  const router = useRouter();
  const [state, action, saving] = useActionState<LanguageState, FormData>(saveLanguageAction, {});
  useEffect(() => {
    if (state.saved) {
      showToast(copy.toasts.saved);
      router.refresh();
    }
  }, [state, router, copy]);

  return (
    <form action={action} className={styles.stack} aria-label={copy.language.label}>
      <Field label={copy.language.label} htmlFor="workspace-language">
        <Select id="workspace-language" name="locale" defaultValue={initial}>
          {LOCALES.map((l) => (
            <option key={l} value={l}>
              {copy.language[l]}
            </option>
          ))}
        </Select>
      </Field>
      <div>
        <Button type="submit" disabled={saving}>
          {copy.split.save}
        </Button>
      </div>
    </form>
  );
}
