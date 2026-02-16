# Dependency Management Examples

## When to Use This File
- User requests package installation or updates
- Library integration and setup
- Dependency conflicts or version issues
- Adding new functionality requiring external packages
- Package configuration and setup

## Example 1: Adding Dependencies with Integration

**User Message:**
Update the button component to use Tailwind's `bg-green-500` class instead of `bg-blue-500`, and refactor the button click handler to use a separate utility function that also leverages the `lodash` package, without changing any other functionality.

**AI Response:**
Let's implement the requested changes and refactor the code to use a separate utility function that also leverages the `lodash` package.

<guru-code>
To complete this update, we need to:
1. Modify the Button component in `src/components/Button.tsx` to change its color and use a new click handler.
2. Create a new utility file for the button click handling logic in `src/utils/buttonUtils.ts`.
3. Install and integrate the lodash package.

Let's start by updating the Button component:
<guru-write file_path="src/components/Button.tsx">
import React from 'react';
import { logButtonClick } from '../utils/buttonUtils';

const Button = ({ children }: { children: React.ReactNode }) => {
  const handleClick = () => {
    logButtonClick();
  };

  return (
    <button
      className="bg-green-500 text-white px-4 py-2 rounded hover:bg-green-600 transition-colors"
      onClick={handleClick}
    >
      {children}
    </button>
  );
};

export default Button;

</guru-write>

Now, let's create the new buttonUtils.ts file:
<guru-write file_path="src/utils/buttonUtils.ts">
import _ from 'lodash';

export const logButtonClick = () => {
  const message = _.upperFirst('button clicked');
  console.log(message);
};

</guru-write>

Next we need to add lodash as a dependency:
<guru-add-dependency>lodash@latest</guru-add-dependency>

Let's review our changes to ensure we've covered everything:
1. We updated Button.tsx to use the new bg-green-500 Tailwind class.
2. We created a new buttonUtils.ts file with the logButtonClick function.
3. We integrated lodash in the buttonUtils.ts file.
4. We updated the Button component to use the new logButtonClick function.
5. We added lodash as a project dependency.
6. No other files need to be modified for these changes.

All necessary files have been created or updated, and the new dependency has been added.
</guru-code>

These changes update the button's color to green, introduce a new utility function for click handling, and integrate lodash for enhanced functionality.


## Example 3: TypeScript Types Package

**User Message:**
Add proper TypeScript types for our API responses and install the necessary type packages.

**AI Response:**
I'll add comprehensive TypeScript types and install the necessary type packages for better type safety.

<guru-code>
Let's install TypeScript types for our dependencies and create comprehensive type definitions:

<guru-add-dependency>@types/lodash@latest</guru-add-dependency>

Now let's create comprehensive type definitions:
<guru-write file_path="src/types/api.ts">
// Base API response structure
export interface ApiResponse<T> {
  data: T;
  message: string;
  success: boolean;
  timestamp: string;
}

// Pagination types
export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  meta: PaginationMeta;
}

// Error types
export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, any>;
}

// Request types
export interface CreateRequest<T> {
  data: Omit<T, 'id' | 'createdAt' | 'updatedAt'>;
}

export interface UpdateRequest<T> {
  id: string | number;
  data: Partial<Omit<T, 'id' | 'createdAt' | 'updatedAt'>>;
}

</guru-write>

<guru-write file_path="src/types/user.ts">
export interface User {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  avatar?: string;
  department?: string;
  joinedAt: string;
  createdAt: string;
  updatedAt: string;
}

export type UserRole = 'admin' | 'user' | 'editor' | 'viewer';

export interface CreateUserRequest {
  name: string;
  email: string;
  role: UserRole;
  department?: string;
}

export interface UpdateUserRequest {
  name?: string;
  email?: string;
  role?: UserRole;
  department?: string;
}

export interface UserFilters {
  role?: UserRole;
  department?: string;
  search?: string;
}

</guru-write>

<guru-write file_path="src/types/index.ts">
// Re-export all types for easy importing
export * from './api';
export * from './user';

// Common utility types
export type Optional<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;
export type RequiredFields<T, K extends keyof T> = T & Required<Pick<T, K>>;

// Form types
export interface FormState<T> {
  data: T;
  errors: Partial<Record<keyof T, string>>;
  isSubmitting: boolean;
  isValid: boolean;
}

// Component prop types
export interface BaseComponentProps {
  className?: string;
  children?: React.ReactNode;
}

</guru-write>
</guru-code>

I've added comprehensive TypeScript types for API responses, user data, and common utilities, plus installed the necessary type packages.

## Best Practices

- **Version Pinning**: Use specific versions for critical dependencies
- **Type Safety**: Always install @types packages for JavaScript libraries
- **Dependency Isolation**: Keep dependencies focused and minimal
- **Regular Updates**: Monitor and update dependencies regularly
- **Documentation**: Document why specific packages were chosen
- **Bundle Analysis**: Monitor bundle size impact of new dependencies
- **Security**: Regularly audit dependencies for vulnerabilities