export type ProductRecord = {
  id: string;
  owner: string;
  name: string;
  description: string;
  category: string;
  subcategory: string;
  images: string[];
  video_url: string | null;
  price: number;
  discount_price: number | null;
  stock_quantity: number;
  condition: 'new' | 'used' | 'refurbished';
  brand: string;
  sku: string;
  variations: { label: string; value: string }[];
  sizes: string[];
  colors: string[];
  delivery_charges: number;
  return_policy: string;
  specifications: Record<string, string>;
  location: string;
  city: string;
  country: string;
  whatsapp_phone: string;
  availability_status: 'in_stock' | 'out_of_stock' | 'pre_order' | 'discontinued';
  created_at: string;
};

export type CartItem = {
  id: string;
  user_id: string;
  product_id: string;
  quantity: number;
  selected_size: string;
  selected_color: string;
  product?: ProductRecord;
};

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'returned';

export type OrderItemRecord = {
  id: string;
  order_id: string;
  product_id: string | null;
  product_name: string;
  product_image: string | null;
  unit_price: number;
  quantity: number;
  selected_size: string;
  selected_color: string;
  delivery_charges: number;
};

export type OrderRecord = {
  id: string;
  order_number: string;
  user_id: string;
  status: OrderStatus;
  subtotal: number;
  delivery_total: number;
  total: number;
  shipping_name: string;
  shipping_phone: string;
  shipping_address: string;
  shipping_city: string;
  payment_method: 'cod' | 'bank_transfer';
  notes: string;
  created_at: string;
  items?: OrderItemRecord[];
};

export type ProductReview = {
  id: string;
  product_id: string;
  user_id: string;
  rating: number;
  review_text: string;
  created_at: string;
  reviewer_name?: string;
};

export type ServiceCatalogRecord = {
  id: string;
  owner: string;
  title: string;
  description: string;
  category: string;
  images: string[];
  video_url: string | null;
  price: number;
  pricing_type: 'fixed' | 'hourly' | 'daily' | 'custom';
  duration_minutes: number;
  available_dates: string[];
  available_times: string[];
  location: string;
  city: string;
  country: string;
  whatsapp_phone: string;
  delivery_method: 'onsite' | 'remote' | 'both';
  requirements: string;
  terms: string;
  availability_status: 'available' | 'busy' | 'unavailable';
  created_at: string;
};

export type BookingStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'rescheduled'
  | 'completed'
  | 'cancelled';

export type ServiceBookingRecord = {
  id: string;
  service_id: string;
  user_id: string;
  booking_date: string;
  booking_time: string;
  customer_name: string;
  customer_phone: string;
  customer_city: string;
  notes: string;
  status: BookingStatus;
  admin_note: string;
  created_at: string;
  service_title?: string;
};

export type JobRecord = {
  id: string;
  owner: string;
  title: string;
  company_name: string;
  company_logo: string | null;
  description: string;
  category: string;
  employment_type: 'full_time' | 'part_time' | 'contract' | 'internship' | 'freelance';
  experience_level: string;
  required_skills: string[];
  education_level: string;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string;
  location: string;
  city: string;
  work_mode: 'remote' | 'onsite' | 'hybrid';
  application_deadline: string;
  vacancies: number;
  responsibilities: string;
  qualifications: string;
  benefits: string;
  application_instructions: string;
  attachments: string[];
  status: 'open' | 'closed' | 'draft';
  created_at: string;
};

export type ApplicationStatus =
  | 'submitted'
  | 'under_review'
  | 'shortlisted'
  | 'interview'
  | 'accepted'
  | 'rejected';

export type JobApplicationRecord = {
  id: string;
  job_id: string;
  user_id: string;
  full_name: string;
  email: string;
  phone: string;
  city: string;
  education: string;
  current_position: string;
  experience: string;
  skills: string;
  portfolio_url: string;
  linkedin_url: string;
  github_url: string;
  additional_info: string;
  consent_given: boolean;
  status: ApplicationStatus;
  admin_note: string;
  created_at: string;
  job_title?: string;
};

export type NotificationRecord = {
  id: string;
  user_id: string;
  actor_id: string | null;
  kind: string;
  title: string;
  body: string;
  target_type: string;
  target_id: string;
  is_read: boolean;
  created_at: string;
  image_url?: string;
  action_label?: string;
  action_url?: string;
};

export type FollowRequestRecord = {
  requester: string;
  target: string;
  status: 'pending' | 'accepted' | 'rejected';
  created_at: string;
  requester_name?: string;
  requester_username?: string;
  requester_avatar_url?: string | null;
};

export type ReportRecord = {
  id: string;
  reporter_id: string;
  target_type: 'user' | 'post' | 'reel' | 'comment' | 'product' | 'service' | 'job' | 'message';
  target_id: string;
  reported_user_id: string | null;
  reason: string;
  category?: string;
  subcategory?: string;
  explanation?: string;
  status: 'open' | 'reviewed' | 'resolved' | 'dismissed';
  resolution_note: string;
  created_at: string;
};

export type AdminOverview = {
  total_users: number;
  suspended_users: number;
  total_posts: number;
  total_reels: number;
  total_views: number;
  total_likes: number;
  total_comments: number;
  total_products: number;
  total_services: number;
  total_orders: number;
  total_revenue: number;
  total_bookings: number;
  total_jobs: number;
  total_applications: number;
  open_reports: number;
  message_reports: number;
  total_conversations: number;
  total_messages: number;
};

export type AdminLogRecord = {
  id: string;
  admin_id: string | null;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown>;
  created_at: string;
};

export const ADMIN_EMAIL = 'trelqotechcontact@gmail.com';

export const PAKISTAN_CITIES = [
  'Lahore',
  'Karachi',
  'Islamabad',
  'Rawalpindi',
  'Faisalabad',
  'Multan',
  'Peshawar',
  'Quetta',
  'Sialkot',
  'Gujranwala',
  'Hyderabad',
  'Remote',
] as const;

export const PRODUCT_CATEGORIES = [
  'Electronics',
  'Computers & Tech',
  'Mobile Accessories',
  'Fashion',
  'Home & Living',
  'Beauty & Care',
  'Sports',
  'Books & Office',
  'Other',
] as const;

export const SERVICE_CATEGORIES = [
  'Web & App Development',
  'UI/UX & Graphic Design',
  'Digital Marketing',
  'IT & Tech Support',
  'Home Repair',
  'Photography & Video',
  'Tutoring & Consulting',
  'Business Services',
  'Other',
] as const;

export const JOB_CATEGORIES = [
  'Technology',
  'Design',
  'Marketing',
  'Sales',
  'Operations',
  'Finance',
  'Customer Support',
  'Education',
  'Other',
] as const;

export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}
