import DashboardClient, { DashboardData } from "@/components/DashboardClient";
import programsData from "@/data/programs.json";

export default function HomePage() {
  return <DashboardClient data={programsData as DashboardData} />;
}
