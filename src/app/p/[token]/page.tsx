import { PreferencesView } from "@/components/PreferencesView";

export const metadata = { title: "Your choice", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <PreferencesView token={(await params).token} />;
}
