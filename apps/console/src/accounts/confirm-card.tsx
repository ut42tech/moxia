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
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background p-6">
      <Card role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex justify-end gap-2">
          <Button variant="outline" onClick={onCancel}>
            キャンセル
          </Button>
          <Button onClick={onConfirm}>{action}</Button>
        </CardContent>
      </Card>
    </div>
  );
}
