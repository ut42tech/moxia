import { Button } from '@moxia/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@moxia/ui/components/card';

export function NotOperatorPage({
  name,
  onSignOut,
}: {
  name: string | null;
  onSignOut: () => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>運営者ではありません</h1>
        </CardTitle>
        <CardDescription>
          {name ? `${name} さんは` : 'このアカウントは'}
          コンソールを使う権限がありません。運営者に頼むか、別のアカウントでサインインしてください。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" onClick={onSignOut}>
          サインアウト
        </Button>
      </CardContent>
    </Card>
  );
}
