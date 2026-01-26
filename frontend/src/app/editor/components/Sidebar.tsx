import { ReactNode } from "react";

export const Sidebar = ({ children }: { children: ReactNode }) => {
  return (
    <aside className="flex flex-col w-60 h-full border-r border-neutral-200 dark:border-neutral-800 bg-white/60 dark:bg-transparent">
      {children}
    </aside>
  );
};

export default Sidebar;
