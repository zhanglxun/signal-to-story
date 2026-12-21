import { expect, it, vi } from 'vitest'
import { createApprovalRequest, decideApprovalRequest } from '@/services/agent-job-service'
import { publishWithApproval } from '@/services/site-publish-service'
import type { ApprovalRequest } from '@/contracts/agent-job'
vi.mock('@/services/agent-job-service',()=>({createApprovalRequest:vi.fn(),decideApprovalRequest:vi.fn()}))
it('stops before approval when another pending request has different metadata',async()=>{
vi.mocked(createApprovalRequest).mockResolvedValue({id:'other',payload:{site_meta:{slug:'same',summary:'另一份摘要'}}} as unknown as ApprovalRequest)
await expect(publishWithApproval({organizationId:'org',documentId:'doc',revision:2,meta:{slug:'same',summary:'当前摘要'}})).rejects.toThrow('重新核对')
expect(decideApprovalRequest).not.toHaveBeenCalled()
})
