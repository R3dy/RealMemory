import { Navigate, Route, Routes } from 'react-router';
import StudioShell from './studio/StudioShell';
import BrainStudio from './studio/BrainStudio';
import KnowledgeForge from './studio/KnowledgeForge';
import LearningLab from './studio/LearningLab';
import Atlas from './pages/Home';
import Memories from './pages/Memories';
import Brain from './pages/Brain';
import Health from './pages/Health';
import Projects from './studio/Projects';
import Onboard from './studio/Onboard';
import Connect from './studio/Connect';
import Settings from './studio/Settings';
import Learning from './studio/Learning';

export default function App() {
  return (
    <Routes>
      <Route element={<StudioShell />}>
        <Route index element={<BrainStudio />} />
        <Route path="learning" element={<Learning />} />
        <Route path="forge" element={<KnowledgeForge />} />
        <Route path="lab" element={<LearningLab />} />
        {/* service setup */}
        <Route path="projects" element={<Projects />} />
        <Route path="projects/new" element={<Onboard />} />
        <Route path="projects/:id" element={<Projects />} />
        <Route path="connect" element={<Connect />} />
        <Route path="settings" element={<Settings />} />
        {/* record views */}
        <Route path="memories" element={<Memories />} />
        <Route path="memories/:id" element={<Memories />} />
        <Route path="atlas" element={<Atlas />} />
        <Route path="live" element={<Brain />} />
        <Route path="memory-health" element={<Health />} />
        <Route path="health" element={<Navigate to="/memory-health" replace />} />
        {/* older links keep working */}
        <Route path="brain" element={<Navigate to="/live" replace />} />
        <Route path="vitals" element={<Navigate to="/memory-health" replace />} />
        <Route path="domains" element={<Navigate to="/atlas" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
