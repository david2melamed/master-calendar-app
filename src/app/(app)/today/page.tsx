import { Suspense } from "react";
import { TodayApp } from "@/components/today/TodayApp";

export const metadata = { title: "Today · Master Calendar" };

export default function TodayPage() {
  return (
    <Suspense>
      <TodayApp />
    </Suspense>
  );
}
