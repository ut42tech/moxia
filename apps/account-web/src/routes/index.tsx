import { createFileRoute } from '@tanstack/react-router';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const Route = createFileRoute('/')({
  component: Home,
});

function Home() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>moxia アカウント</h1>
        </CardTitle>
        <CardDescription>招待リンクやヘッドセットの承認はここで行います。</CardDescription>
      </CardHeader>
    </Card>
  );
}
