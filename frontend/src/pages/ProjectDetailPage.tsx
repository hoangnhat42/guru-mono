import { useParams } from "react-router-dom";
import { WorkspaceDashboard } from "@/app/projects/components/WorkspaceDashboard";

export default function ProjectDetailPage() {
  const { containerId } = useParams<{ containerId: string }>();

  if (!containerId) return null;

  return <WorkspaceDashboard containerId={containerId} />;
}
