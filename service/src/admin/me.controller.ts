import { Controller, Get } from '@nestjs/common';
import { type Admin, Allow, CurrentAdmin } from '../auth/access.js';
import type { MeView } from './admin.contract.js';

@Controller('admin/api/me')
@Allow('admin')
export class MeController {
  @Get()
  me(@CurrentAdmin() admin: Admin): MeView {
    return { email: admin.email };
  }
}
