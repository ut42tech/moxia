import { Button } from '@moxia/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@moxia/ui/components/card';

/** The account's name before mixed reality (spec 0003), and the way to hand the headset on. */
export function SignedInPage({
  name,
  onContinue,
  onSignOut,
}: {
  name: string;
  onContinue: () => void;
  onSignOut: () => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>{name} としてサインインしています</h1>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={onSignOut}>
          サインアウト
        </Button>
        <Button onClick={onContinue}>続ける</Button>
      </CardContent>
    </Card>
  );
}
