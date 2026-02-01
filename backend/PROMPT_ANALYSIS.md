# Phân tích Prompt và Kế hoạch Cải tiến

## 📊 Phân tích Prompt Hiện tại

### Điểm mạnh
1. **Cấu trúc rõ ràng**: Có các section được định nghĩa tốt (role, guidelines, examples)
2. **Chi tiết về file operations**: Các command `<guru-write>`, `<guru-delete>`, `<guru-rename>` được document rõ
3. **Examples đầy đủ**: Có nhiều examples minh họa cách sử dụng

### Điểm yếu cần cải thiện

#### 1. **Thiếu ràng buộc FRONTEND-ONLY**
**Vấn đề**: Prompt hiện tại không có constraint rõ ràng về việc chỉ generate frontend code
```
# Prompt cũ
"Use React Query for server state"
"Utilize route handlers for API routes"
"Implement proper authentication flows"
```
→ Những hướng dẫn này có thể khiến AI generate backend code

#### 2. **Thiếu Debugging Strategy (Học từ Lovable)**
Lovable's key insight:
> "70% of developers spend more time debugging AI-generated code than they gain in speed"

**Prompt cũ thiếu**:
- Hướng dẫn sử dụng console logs có mục đích
- Strategy khi gặp error
- Cách isolate và test components

#### 3. **Thiếu Dynamic Context Injection (Học từ v0)**
v0's approach:
> "We detect AI-related intent using embeddings and keyword matching. When a message is tagged as AI-related and relevant to the AI SDK, we inject knowledge into the prompt"

**Prompt cũ**: Static, không có mechanism để inject dynamic knowledge

#### 4. **Thiếu Auto-fix Strategy (Học từ v0)**
v0's LLM Suspense:
> "Manipulates text as it streams... These fixes run in under 250 milliseconds and only when needed"

**Prompt cũ**: Không có guidance cho common fixes

#### 5. **Response Format quá phức tạp**
Có quá nhiều tags (`<guru-thinking>`, `<guru-error>`, `<guru-success>`) nhưng không rõ khi nào dùng

#### 6. **Duplicate Content**
Nhiều phần bị lặp lại trong prompt, làm tăng token count không cần thiết

---

## 🔍 Insights từ Lovable & v0

### Từ Lovable - Essential Debugging Tips

| Tip | Áp dụng vào Prompt |
|-----|-------------------|
| Reproduce & Document | Thêm hướng dẫn viết console.log có mục đích |
| Analyze Logs | Nhấn mạnh việc đọc và sử dụng console logs |
| Refine Prompts | Hướng dẫn user cách describe rõ hơn |
| Isolate Components | Best practice tách component nhỏ |
| Manual Reviews | Checklist trước khi hoàn thành code |

### Từ v0 - Technical Approaches

| Approach | Áp dụng vào Prompt |
|----------|-------------------|
| Dynamic System Prompt | Context injection cho specific topics |
| LLM Suspense | Common auto-fixes như import corrections |
| Autofixers | Guidance cho common patterns (QueryClientProvider, etc.) |

---

## ✨ Các Cải tiến trong prompt_v2.txt

### 1. **Frontend-Only Constraint (MỚI)**
```xml
<critical-constraints>
## FRONTEND ONLY - NO BACKEND CODE
This application is purely frontend. You MUST NOT generate:
- API routes (app/api/*)
- Server actions
- Database connections
- Authentication backends
...
</critical-constraints>
```

### 2. **Debugging Strategies Section (MỚI)**
```xml
<debugging-strategies>
## When Errors Occur:
1. READ the console logs carefully
2. Check for common issues
3. Proactive error prevention
...
</debugging-strategies>
```

### 3. **Mock Data Patterns (MỚI)**
Thay vì để AI generate API calls, cung cấp patterns cho mock data:
```typescript
// Static Data
const MOCK_USERS = [...]

// Simulated Async  
await new Promise(resolve => setTimeout(resolve, 1000));

// Local Storage
localStorage.setItem(key, JSON.stringify(data));
```

### 4. **Quality Checklist (MỚI)**
```xml
<quality-checklist>
Before completing any response, verify:
□ All imports are valid
□ Design is responsive
□ Console.log statements added
□ No backend code generated
...
</quality-checklist>
```

### 5. **Error Recovery Section (MỚI)**
```xml
<error-recovery>
## Common Mistakes to Avoid:
- Using unescaped quotes
- Missing "use client"
- Importing from non-existent files
...
</error-recovery>
```

### 6. **Streamlined Structure**
- Loại bỏ duplicate content
- Giữ lại chỉ 1 role definition
- Gộp guidelines vào core-principles
- Examples ngắn gọn hơn nhưng đầy đủ

### 7. **Available Libraries Documentation**
Rõ ràng hơn về cách sử dụng các library có sẵn:
```xml
<available-libraries>
### Icons (lucide-react)
import { Home, Settings } from "lucide-react"

### Toast Notifications (sonner)
toast.success("Operation completed!")
...
</available-libraries>
```

---

## 📈 So sánh Token Count (Ước tính)

| Metric | Prompt Cũ | Prompt Mới |
|--------|-----------|------------|
| Lines | ~1143 | ~400 |
| Characters | ~45,000 | ~15,000 |
| Token (ước tính) | ~11,000 | ~4,000 |
| Reduction | - | **~65%** |

---

## 🎯 Recommendations

### Immediate Actions
1. ✅ **Sử dụng prompt_v2.txt** thay cho prompt.txt
2. ✅ **Test với các use cases phổ biến** để verify behavior
3. ✅ **Monitor console logs** để xem AI có follow debugging guidelines không

### Future Improvements (Backend changes needed)

#### 1. Dynamic Context Injection (like v0)
```typescript
// In llm.ts
function buildSystemPrompt(userMessage: string) {
  let prompt = basePrompt;
  
  // Detect intent and inject relevant context
  if (containsFormIntent(userMessage)) {
    prompt += FORM_PATTERNS_CONTEXT;
  }
  if (containsChartIntent(userMessage)) {
    prompt += RECHARTS_EXAMPLES;
  }
  
  return prompt;
}
```

#### 2. LLM Suspense / Post-processing (like v0)
```typescript
// Post-process LLM output
function autoFixOutput(output: string): string {
  // Fix common import errors
  output = fixLucideImports(output);
  
  // Ensure "use client" is present for interactive components
  output = ensureUseClient(output);
  
  // Fix unescaped quotes
  output = escapeQuotes(output);
  
  return output;
}
```

#### 3. Error Pattern Learning
```typescript
// Track common errors and inject prevention knowledge
interface ErrorPattern {
  pattern: RegExp;
  prevention: string;
  frequency: number;
}

// Inject most frequent error preventions into prompt
```

---

## 📋 Testing Checklist

Test prompt mới với các scenarios:

- [ ] **Simple UI request**: "Create a landing page"
- [ ] **Form creation**: "Create a contact form"
- [ ] **Data display**: "Create a user dashboard" (verify no backend code)
- [ ] **Interactive component**: "Create a todo list"
- [ ] **Chart/visualization**: "Create a sales chart"
- [ ] **Error recovery**: Intentionally cause an error and see response
- [ ] **Complex request**: "Create a full e-commerce product page"

---

## 📝 Conclusion

Prompt mới (`prompt_v2.txt`) được thiết kế với:

1. **Clear constraints** - Không generate backend code
2. **Better debugging** - Học từ Lovable's approach
3. **Streamlined structure** - Giảm 65% token count
4. **Practical examples** - Mock data patterns
5. **Quality assurance** - Checklist trước khi complete
6. **Error recovery** - Guidance khi có lỗi

Để maximize effectiveness, cần implement thêm:
- Dynamic context injection ở backend
- Post-processing/auto-fix layer
- Error pattern learning system
