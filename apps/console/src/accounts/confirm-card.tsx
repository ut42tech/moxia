import { useEffect, useRef } from 'react';
import { Button } from '@moxia/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@moxia/ui/components/card';

/**
 * Asks before an action that changes who can do what. An opaque layer covers the page and a
 * card sits in front, so nothing underneath can be pressed or read while it is open.
 */
export function ConfirmCard({
  title,
  description,
  action,
  onConfirm,
  onCancel,
}: {
  title: string;
  description: string;
  action: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // showModal makes the rest of the page inert; focus starts on the safe choice.
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    cancelButton.current?.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      className="fixed inset-0 m-0 flex h-full max-h-none w-full max-w-none items-center justify-center bg-background p-6 backdrop:bg-background"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex justify-end gap-2">
          <Button ref={cancelButton} variant="outline" onClick={onCancel}>
            キャンセル
          </Button>
          <Button onClick={onConfirm}>{action}</Button>
        </CardContent>
      </Card>
    </dialog>
  );
}
