import { Navigate, Route, Routes } from 'react-router';
import StudioShell from './studio/StudioShell';
import BrainStudio from './studio/BrainStudio';
import KnowledgeForge from './studio/KnowledgeForge';
import LearningLab from './studio/LearningLab';
import Atlas from './pages/Home';
import Memories from './pages/Memories';
import Brain from './pages/Brain';
import Health from './pages/Health';

export default function App() {
  return (
    <Routes>
      <Route element={<StudioShell />}>
        <Route index element={<BrainStudio />} />
        <Route path="forge" element={<KnowledgeForge />} />
        <Route path="lab" element={<LearningLab />} />
        {/* record views */}
        <Route path="memories" element={<Memories />} />
        <Route path="memories/:id" element={<Memories />} />
        <Route path="atlas" element={<Atlas />} />
        <Route path="live" element={<Brain />} />
        <Route path="health" element={<Health />} />
        {/* older links keep working */}
        <Route path="brain" element={<Navigate to="/live" replace />} />
        <Route path="vitals" element={<Navigate to="/health" replace />} />
        <Route path="domains" element={<Navigate to="/atlas" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
