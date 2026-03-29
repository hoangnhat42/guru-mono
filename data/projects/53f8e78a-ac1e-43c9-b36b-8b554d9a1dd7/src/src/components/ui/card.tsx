interface CardProps extends React.HTMLAttributes<HTMLDivElement> {}

export function Card({ className = "", children, ...props }: CardProps) {
  return (
    <div className={`bg-zinc-900 border border-zinc-800 rounded-lg ${className}`} {...props}>
      {children}
    </div>
  );
}

export function CardHeader({ className = "", children, ...props }: CardProps) {
  return <div className={`p-4 border-b border-zinc-800 ${className}`} {...props}>{children}</div>;
}

export function CardContent({ className = "", children, ...props }: CardProps) {
  return <div className={`p-4 ${className}`} {...props}>{children}</div>;
}

export function CardTitle({ className = "", children, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={`text-lg font-semibold ${className}`} {...props}>{children}</h3>;
}
