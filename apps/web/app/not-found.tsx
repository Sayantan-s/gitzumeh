import { NotFoundStacked } from "@/components/motion/not-found/stacked";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <NotFoundStacked
        description="This page doesn’t exist, or you don’t have access to it."
        homeHref="/"
        homeLabel="Go to DevTrack"
        browseHref="/sign-in"
        browseLabel="Sign in"
      />
    </main>
  );
}
