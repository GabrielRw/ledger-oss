"use client";

import { startTransition, type FormEvent } from "react";

/**
 * Submits a form to a `useActionState` action without React's automatic
 * form reset, so a form the server refused keeps what was typed (and a
 * controlled select keeps its value in the DOM too).
 */
export function submitWith(dispatch: (form: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    startTransition(() => dispatch(form));
  };
}
