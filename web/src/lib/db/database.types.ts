export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      alert_log: {
        Row: {
          count: number
          key: string
          last_sent_at: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          key: string
          last_sent_at?: string
        }
        Update: {
          count?: number
          key?: string
          last_sent_at?: string
        }
        Relationships: []
      }
      candidates: {
        Row: {
          created_at: string
          email_frequency: string
          embedding: string | null
          feedback_asked_at: string | null
          full_name: string | null
          id: string
          last_alert_at: string | null
          last_digest_at: string | null
          last_matched_at: string | null
          last_nudge_at: string | null
          last_nudge_stage: string | null
          matches_seen_at: string | null
          notify_when_matches: boolean
          onboarding_completed_at: string | null
          parse_error: string | null
          parse_status: string
          parsed_profile: Json | null
          preferences: Json
          resume_path: string | null
          resume_text: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email_frequency?: string
          embedding?: string | null
          feedback_asked_at?: string | null
          full_name?: string | null
          id?: string
          last_alert_at?: string | null
          last_digest_at?: string | null
          last_matched_at?: string | null
          last_nudge_at?: string | null
          last_nudge_stage?: string | null
          matches_seen_at?: string | null
          notify_when_matches?: boolean
          onboarding_completed_at?: string | null
          parse_error?: string | null
          parse_status?: string
          parsed_profile?: Json | null
          preferences?: Json
          resume_path?: string | null
          resume_text?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          email_frequency?: string
          embedding?: string | null
          feedback_asked_at?: string | null
          full_name?: string | null
          id?: string
          last_alert_at?: string | null
          last_digest_at?: string | null
          last_matched_at?: string | null
          last_nudge_at?: string | null
          last_nudge_stage?: string | null
          matches_seen_at?: string | null
          notify_when_matches?: boolean
          onboarding_completed_at?: string | null
          parse_error?: string | null
          parse_status?: string
          parsed_profile?: Json | null
          preferences?: Json
          resume_path?: string | null
          resume_text?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      companies: {
        Row: {
          active_job_count: number
          business_model: string | null
          careers_url: string | null
          company_type: string | null
          consecutive_failures: number
          country: string | null
          country_source: string | null
          created_at: string
          discovered_from: string
          discovered_via_company_id: string | null
          discovery_hint: Json | null
          domain: string
          evaluate_first: boolean
          evaluated_at: string | null
          evaluation_claimed_at: string | null
          facts_at: string | null
          facts_confidence: string | null
          facts_source: string | null
          founded_year: number | null
          health: string
          hq_city: string | null
          hq_country: string | null
          id: string
          in_demand: boolean | null
          industry: string | null
          is_tech: boolean | null
          last_content_hash: string | null
          last_good_job_count: number | null
          last_scraped_at: string | null
          last_success_at: string | null
          links_scanned_at: string | null
          listed: boolean
          logo_url: string | null
          name: string
          next_scrape_at: string
          ownership: string | null
          region: string
          review_reason: string | null
          scrape_interval_hours: number
          size_band: string | null
          status: string
          updated_at: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          active_job_count?: number
          business_model?: string | null
          careers_url?: string | null
          company_type?: string | null
          consecutive_failures?: number
          country?: string | null
          country_source?: string | null
          created_at?: string
          discovered_from?: string
          discovered_via_company_id?: string | null
          discovery_hint?: Json | null
          domain: string
          evaluate_first?: boolean
          evaluated_at?: string | null
          evaluation_claimed_at?: string | null
          facts_at?: string | null
          facts_confidence?: string | null
          facts_source?: string | null
          founded_year?: number | null
          health?: string
          hq_city?: string | null
          hq_country?: string | null
          id?: string
          in_demand?: boolean | null
          industry?: string | null
          is_tech?: boolean | null
          last_content_hash?: string | null
          last_good_job_count?: number | null
          last_scraped_at?: string | null
          last_success_at?: string | null
          links_scanned_at?: string | null
          listed?: boolean
          logo_url?: string | null
          name: string
          next_scrape_at?: string
          ownership?: string | null
          region?: string
          review_reason?: string | null
          scrape_interval_hours?: number
          size_band?: string | null
          status?: string
          updated_at?: string
          website?: string | null
        }
        Update: {
          active_job_count?: number
          business_model?: string | null
          careers_url?: string | null
          company_type?: string | null
          consecutive_failures?: number
          country?: string | null
          country_source?: string | null
          created_at?: string
          discovered_from?: string
          discovered_via_company_id?: string | null
          discovery_hint?: Json | null
          domain?: string
          evaluate_first?: boolean
          evaluated_at?: string | null
          evaluation_claimed_at?: string | null
          facts_at?: string | null
          facts_confidence?: string | null
          facts_source?: string | null
          founded_year?: number | null
          health?: string
          hq_city?: string | null
          hq_country?: string | null
          id?: string
          in_demand?: boolean | null
          industry?: string | null
          is_tech?: boolean | null
          last_content_hash?: string | null
          last_good_job_count?: number | null
          last_scraped_at?: string | null
          last_success_at?: string | null
          links_scanned_at?: string | null
          listed?: boolean
          logo_url?: string | null
          name?: string
          next_scrape_at?: string
          ownership?: string | null
          region?: string
          review_reason?: string | null
          scrape_interval_hours?: number
          size_band?: string | null
          status?: string
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "companies_discovered_via_company_id_fkey"
            columns: ["discovered_via_company_id"]
            isOneToOne: false
            referencedRelation: "admin_company_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "companies_discovered_via_company_id_fkey"
            columns: ["discovered_via_company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_links: {
        Row: {
          first_seen_at: string
          from_company_id: string
          source_url: string | null
          to_company_id: string | null
          to_domain: string
        }
        ComputedFields: never
        Insert: {
          first_seen_at?: string
          from_company_id: string
          source_url?: string | null
          to_company_id?: string | null
          to_domain: string
        }
        Update: {
          first_seen_at?: string
          from_company_id?: string
          source_url?: string | null
          to_company_id?: string | null
          to_domain?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_links_from_company_id_fkey"
            columns: ["from_company_id"]
            isOneToOne: false
            referencedRelation: "admin_company_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_links_from_company_id_fkey"
            columns: ["from_company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_links_to_company_id_fkey"
            columns: ["to_company_id"]
            isOneToOne: false
            referencedRelation: "admin_company_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_links_to_company_id_fkey"
            columns: ["to_company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_pages: {
        Row: {
          company_id: string
          discovered_at: string
          job_count: number | null
          kind: string
          last_seen_at: string
          source: string
          url: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          discovered_at?: string
          job_count?: number | null
          kind: string
          last_seen_at?: string
          source: string
          url: string
        }
        Update: {
          company_id?: string
          discovered_at?: string
          job_count?: number | null
          kind?: string
          last_seen_at?: string
          source?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_pages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "admin_company_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_pages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      company_sources: {
        Row: {
          ats_slug: string | null
          company_id: string
          confidence: number
          config: Json
          detected_at: string
          failures: number
          id: string
          last_success_at: string | null
          method: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          ats_slug?: string | null
          company_id: string
          confidence?: number
          config?: Json
          detected_at?: string
          failures?: number
          id?: string
          last_success_at?: string | null
          method: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          ats_slug?: string | null
          company_id?: string
          confidence?: number
          config?: Json
          detected_at?: string
          failures?: number
          id?: string
          last_success_at?: string | null
          method?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_sources_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "admin_company_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_sources_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      digests: {
        Row: {
          candidate_id: string
          email_id: string | null
          error: string | null
          id: string
          match_ids: string[]
          sent_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          candidate_id: string
          email_id?: string | null
          error?: string | null
          id?: string
          match_ids?: string[]
          sent_at?: string
          status?: string
        }
        Update: {
          candidate_id?: string
          email_id?: string | null
          error?: string | null
          id?: string
          match_ids?: string[]
          sent_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "digests_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "candidates"
            referencedColumns: ["id"]
          },
        ]
      }
      discovery_cursors: {
        Row: {
          cursor: Json
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cursor?: Json
          name: string
          updated_at?: string
        }
        Update: {
          cursor?: Json
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      embedding_batches: {
        Row: {
          created_at: string
          name: string
          size: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          name: string
          size: number
        }
        Update: {
          created_at?: string
          name?: string
          size?: number
        }
        Relationships: []
      }
      employer_submissions: {
        Row: {
          candidate_id: string | null
          checked_at: string | null
          company_id: string | null
          company_name: string | null
          created_at: string
          detail: string | null
          domain: string
          id: string
          jobs_found: number | null
          status: string
          submitted_url: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          candidate_id?: string | null
          checked_at?: string | null
          company_id?: string | null
          company_name?: string | null
          created_at?: string
          detail?: string | null
          domain: string
          id?: string
          jobs_found?: number | null
          status?: string
          submitted_url: string
          user_id: string
        }
        Update: {
          candidate_id?: string | null
          checked_at?: string | null
          company_id?: string | null
          company_name?: string | null
          created_at?: string
          detail?: string | null
          domain?: string
          id?: string
          jobs_found?: number | null
          status?: string
          submitted_url?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "employer_submissions_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "candidates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employer_submissions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "admin_company_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employer_submissions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      insight_daily: {
        Row: {
          created_at: string
          day: string
          metrics: Json
          scope_key: string
          scope_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day: string
          metrics: Json
          scope_key: string
          scope_type: string
        }
        Update: {
          created_at?: string
          day?: string
          metrics?: Json
          scope_key?: string
          scope_type?: string
        }
        Relationships: []
      }
      insight_reports: {
        Row: {
          created_at: string
          finding_ids: string[]
          id: string
          kind: string
          payload: Json
          period_key: string
          published_at: string | null
          rates_used: Json | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          finding_ids?: string[]
          id?: string
          kind: string
          payload: Json
          period_key: string
          published_at?: string | null
          rates_used?: Json | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          finding_ids?: string[]
          id?: string
          kind?: string
          payload?: Json
          period_key?: string
          published_at?: string | null
          rates_used?: Json | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      job_location_count_cache: {
        Row: {
          kind: string
          n: number
          role_family: string
          value: string
        }
        ComputedFields: never
        Insert: {
          kind: string
          n: number
          role_family: string
          value: string
        }
        Update: {
          kind?: string
          n?: number
          role_family?: string
          value?: string
        }
        Relationships: []
      }
      job_cities: {
        Row: {
          city: string
          job_id: string
        }
        ComputedFields: never
        Insert: {
          city: string
          job_id: string
        }
        Update: {
          city?: string
          job_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_cities_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "admin_job_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_cities_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_places: {
        Row: {
          job_id: string
          place: string
        }
        ComputedFields: never
        Insert: {
          job_id: string
          place: string
        }
        Update: {
          job_id?: string
          place?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_places_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "admin_job_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_places_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_events: {
        Row: {
          at: string
          company_id: string
          detail: Json
          event: string
          id: number
          job_id: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          company_id: string
          detail?: Json
          event: string
          id?: never
          job_id: string
          reason?: string | null
        }
        Update: {
          at?: string
          company_id?: string
          detail?: Json
          event?: string
          id?: never
          job_id?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_events_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "admin_company_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_events_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_events_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "admin_job_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_events_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_embedding_claims: {
        Row: {
          batch: string
          claimed_at: string
          job_id: string
          text_hash: string
        }
        ComputedFields: never
        Insert: {
          batch: string
          claimed_at?: string
          job_id: string
          text_hash: string
        }
        Update: {
          batch?: string
          claimed_at?: string
          job_id?: string
          text_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_embedding_claims_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "admin_job_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_embedding_claims_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_facts: {
        Row: {
          clearance: string | null
          confidence: string | null
          description_hash: string
          domain: string | null
          education: string | null
          extracted_at: string
          job_id: string
          languages: string[]
          manages_people: boolean | null
          model: string
          nice_skills: string[]
          on_call: boolean | null
          required_skills: string[]
          role_family: string | null
          seniority: string | null
          summary: string | null
          timezone_limit: string | null
          travel: string | null
          visa_evidence: string | null
          visa_sponsorship: string | null
          years_max: number | null
          years_min: number | null
        }
        ComputedFields: never
        Insert: {
          clearance?: string | null
          confidence?: string | null
          description_hash: string
          domain?: string | null
          education?: string | null
          extracted_at?: string
          job_id: string
          languages?: string[]
          manages_people?: boolean | null
          model: string
          nice_skills?: string[]
          on_call?: boolean | null
          required_skills?: string[]
          role_family?: string | null
          seniority?: string | null
          summary?: string | null
          timezone_limit?: string | null
          travel?: string | null
          visa_evidence?: string | null
          visa_sponsorship?: string | null
          years_max?: number | null
          years_min?: number | null
        }
        Update: {
          clearance?: string | null
          confidence?: string | null
          description_hash?: string
          domain?: string | null
          education?: string | null
          extracted_at?: string
          job_id?: string
          languages?: string[]
          manages_people?: boolean | null
          model?: string
          nice_skills?: string[]
          on_call?: boolean | null
          required_skills?: string[]
          role_family?: string | null
          seniority?: string | null
          summary?: string | null
          timezone_limit?: string | null
          travel?: string | null
          visa_evidence?: string | null
          visa_sponsorship?: string | null
          years_max?: number | null
          years_min?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "job_facts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "admin_job_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_facts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_lineage: {
        Row: {
          job_id: string
          lineage_key: string
        }
        ComputedFields: never
        Insert: {
          job_id: string
          lineage_key: string
        }
        Update: {
          job_id?: string
          lineage_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_lineage_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "admin_job_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_lineage_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      jobs: {
        Row: {
          apply_url: string | null
          close_reason: string | null
          closed_at: string | null
          company_id: string
          content_hash: string | null
          countries: string[]
          created_at: string
          department: string | null
          description: string | null
          embedding: string | null
          embedding_hash: string | null
          employment_type: string | null
          enrich_error: string | null
          enriched_at: string | null
          external_id: string | null
          first_seen_at: string
          id: string
          in_region: boolean | null
          last_seen_at: string
          location_raw: string | null
          locations: string[]
          missing_count: number
          posted_at: string | null
          regions: string[]
          remote_scope: string | null
          role_family: string | null
          salary_currency: string | null
          salary_max: number | null
          salary_min: number | null
          seniority: string | null
          skills: string[]
          status: string
          title: string
          updated_at: string
          url: string
          verified_at: string | null
          workplace: string
        }
        ComputedFields: never
        Insert: {
          apply_url?: string | null
          close_reason?: string | null
          closed_at?: string | null
          company_id: string
          content_hash?: string | null
          countries?: string[]
          created_at?: string
          department?: string | null
          description?: string | null
          embedding?: string | null
          embedding_hash?: string | null
          employment_type?: string | null
          enrich_error?: string | null
          enriched_at?: string | null
          external_id?: string | null
          first_seen_at?: string
          id?: string
          in_region?: boolean | null
          last_seen_at?: string
          location_raw?: string | null
          locations?: string[]
          missing_count?: number
          posted_at?: string | null
          regions?: string[]
          remote_scope?: string | null
          role_family?: string | null
          salary_currency?: string | null
          salary_max?: number | null
          salary_min?: number | null
          seniority?: string | null
          skills?: string[]
          status?: string
          title: string
          updated_at?: string
          url: string
          verified_at?: string | null
          workplace?: string
        }
        Update: {
          apply_url?: string | null
          close_reason?: string | null
          closed_at?: string | null
          company_id?: string
          content_hash?: string | null
          countries?: string[]
          created_at?: string
          department?: string | null
          description?: string | null
          embedding?: string | null
          embedding_hash?: string | null
          employment_type?: string | null
          enrich_error?: string | null
          enriched_at?: string | null
          external_id?: string | null
          first_seen_at?: string
          id?: string
          in_region?: boolean | null
          last_seen_at?: string
          location_raw?: string | null
          locations?: string[]
          missing_count?: number
          posted_at?: string | null
          regions?: string[]
          remote_scope?: string | null
          role_family?: string | null
          salary_currency?: string | null
          salary_max?: number | null
          salary_min?: number | null
          seniority?: string | null
          skills?: string[]
          status?: string
          title?: string
          updated_at?: string
          url?: string
          verified_at?: string | null
          workplace?: string
        }
        Relationships: [
          {
            foreignKeyName: "jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "admin_company_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      long_listed: {
        Row: {
          company_id: string
          countries: string[]
          ended_at: string | null
          first_seen_at: string
          id: string
          job_key: string
          last_seen_at: string
          lineage_key: string | null
          location_raw: string | null
          missing_count: number
          posted_at: string
          role_family: string | null
          title: string
          url: string
          workplace: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          countries?: string[]
          ended_at?: string | null
          first_seen_at?: string
          id?: string
          job_key: string
          last_seen_at?: string
          lineage_key?: string | null
          location_raw?: string | null
          missing_count?: number
          posted_at: string
          role_family?: string | null
          title: string
          url: string
          workplace?: string
        }
        Update: {
          company_id?: string
          countries?: string[]
          ended_at?: string | null
          first_seen_at?: string
          id?: string
          job_key?: string
          last_seen_at?: string
          lineage_key?: string | null
          location_raw?: string | null
          missing_count?: number
          posted_at?: string
          role_family?: string | null
          title?: string
          url?: string
          workplace?: string
        }
        Relationships: [
          {
            foreignKeyName: "long_listed_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "admin_company_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "long_listed_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      match_progress: {
        Row: {
          candidate_id: string
          progress: Json
          run_started_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          candidate_id: string
          progress?: Json
          run_started_at?: string
          updated_at?: string
        }
        Update: {
          candidate_id?: string
          progress?: Json
          run_started_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "match_progress_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: true
            referencedRelation: "candidates"
            referencedColumns: ["id"]
          },
        ]
      }
      matches: {
        Row: {
          candidate_id: string
          created_at: string
          explanation: Json
          id: string
          job_id: string
          model: string | null
          score: number
          shown_at: string | null
          state: string
          updated_at: string
          verdict: string
        }
        ComputedFields: never
        Insert: {
          candidate_id: string
          created_at?: string
          explanation?: Json
          id?: string
          job_id: string
          model?: string | null
          score: number
          shown_at?: string | null
          state?: string
          updated_at?: string
          verdict: string
        }
        Update: {
          candidate_id?: string
          created_at?: string
          explanation?: Json
          id?: string
          job_id?: string
          model?: string | null
          score?: number
          shown_at?: string | null
          state?: string
          updated_at?: string
          verdict?: string
        }
        Relationships: [
          {
            foreignKeyName: "matches_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "candidates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "admin_job_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      product_events: {
        Row: {
          created_at: string
          id: string
          name: string
          properties: Json
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          properties?: Json
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          properties?: Json
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          exclude_from_tracking: boolean
          full_name: string | null
          id: string
          role: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          exclude_from_tracking?: boolean
          full_name?: string | null
          id: string
          role?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string
          exclude_from_tracking?: boolean
          full_name?: string | null
          id?: string
          role?: string
          updated_at?: string
        }
        Relationships: []
      }
      quarantine: {
        Row: {
          company_id: string | null
          created_at: string
          id: string
          payload: Json
          reason: string
          resolved_at: string | null
          scrape_run_id: string | null
        }
        ComputedFields: never
        Insert: {
          company_id?: string | null
          created_at?: string
          id?: string
          payload: Json
          reason: string
          resolved_at?: string | null
          scrape_run_id?: string | null
        }
        Update: {
          company_id?: string | null
          created_at?: string
          id?: string
          payload?: Json
          reason?: string
          resolved_at?: string | null
          scrape_run_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quarantine_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "admin_company_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quarantine_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quarantine_scrape_run_id_fkey"
            columns: ["scrape_run_id"]
            isOneToOne: false
            referencedRelation: "scrape_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      scrape_runs: {
        Row: {
          batch_id: string | null
          company_id: string
          content_hash: string | null
          dry_run: boolean
          duration_ms: number | null
          error: string | null
          error_class: string | null
          finished_at: string | null
          id: string
          jobs_closed: number
          jobs_found: number
          jobs_missing: number
          jobs_new: number
          jobs_updated: number
          method: string | null
          quarantined: number
          snapshot_path: string | null
          started_at: string
          status: string
          trigger_run_id: string | null
        }
        ComputedFields: never
        Insert: {
          batch_id?: string | null
          company_id: string
          content_hash?: string | null
          dry_run?: boolean
          duration_ms?: number | null
          error?: string | null
          error_class?: string | null
          finished_at?: string | null
          id?: string
          jobs_closed?: number
          jobs_found?: number
          jobs_missing?: number
          jobs_new?: number
          jobs_updated?: number
          method?: string | null
          quarantined?: number
          snapshot_path?: string | null
          started_at?: string
          status: string
          trigger_run_id?: string | null
        }
        Update: {
          batch_id?: string | null
          company_id?: string
          content_hash?: string | null
          dry_run?: boolean
          duration_ms?: number | null
          error?: string | null
          error_class?: string | null
          finished_at?: string | null
          id?: string
          jobs_closed?: number
          jobs_found?: number
          jobs_missing?: number
          jobs_new?: number
          jobs_updated?: number
          method?: string | null
          quarantined?: number
          snapshot_path?: string | null
          started_at?: string
          status?: string
          trigger_run_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "scrape_runs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "admin_company_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scrape_runs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          current_period_end: string | null
          price_id: string | null
          status: string | null
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          current_period_end?: string | null
          price_id?: string | null
          status?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          current_period_end?: string | null
          price_id?: string | null
          status?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      title_profiles: {
        Row: {
          confidence: string
          family: string
          labelled_at: string
          model: string
          seniority: string | null
          shape: string
          title_key: string
        }
        ComputedFields: never
        Insert: {
          confidence: string
          family: string
          labelled_at?: string
          model: string
          seniority?: string | null
          shape: string
          title_key: string
        }
        Update: {
          confidence?: string
          family?: string
          labelled_at?: string
          model?: string
          seniority?: string | null
          shape?: string
          title_key?: string
        }
        Relationships: []
      }
      waitlist: {
        Row: {
          created_at: string
          email: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      waitlist_details: {
        Row: {
          country: string | null
          created_at: string
          expected_pay: number | null
          field: string | null
          id: string
          role_type: string[] | null
          seniority: string | null
          waitlist_id: string
          work_type: string[] | null
        }
        ComputedFields: never
        Insert: {
          country?: string | null
          created_at?: string
          expected_pay?: number | null
          field?: string | null
          id?: string
          role_type?: string[] | null
          seniority?: string | null
          waitlist_id: string
          work_type?: string[] | null
        }
        Update: {
          country?: string | null
          created_at?: string
          expected_pay?: number | null
          field?: string | null
          id?: string
          role_type?: string[] | null
          seniority?: string | null
          waitlist_id?: string
          work_type?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "waitlist_details_waitlist_id_fkey"
            columns: ["waitlist_id"]
            isOneToOne: false
            referencedRelation: "waitlist"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      admin_company_state: {
        Row: {
          active_job_count: number | null
          ats_slug: string | null
          bucket: string | null
          careers_url: string | null
          consecutive_failures: number | null
          country: string | null
          discovered_from: string | null
          domain: string | null
          evaluate_first: boolean | null
          evaluated_at: string | null
          health: string | null
          id: string | null
          last_error: string | null
          last_run_at: string | null
          last_scraped_at: string | null
          last_success_at: string | null
          method: string | null
          name: string | null
          next_scrape_at: string | null
          reason: string | null
          region: string | null
          review_reason: string | null
          source_url: string | null
          status: string | null
          website: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      admin_job_state: {
        Row: {
          bucket: string | null
          company_domain: string | null
          company_id: string | null
          company_name: string | null
          enrich_error: string | null
          enriched_at: string | null
          first_seen_at: string | null
          id: string | null
          in_region: boolean | null
          last_seen_at: string | null
          location_raw: string | null
          missing_count: number | null
          no_embedding: boolean | null
          reason: string | null
          status: string | null
          title: string | null
          updated_at: string | null
          url: string | null
          verified_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "admin_company_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      admin_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_pipeline: {
        Args: Record<PropertyKey, never>
        Returns: {
          bucket: string
          entity: string
          n: number
          reason: string
        }[]
      }
      claim_due_companies: {
        Args: { p_lease_minutes?: number; p_limit: number }
        Returns: {
          company_id: string
          method: string
        }[]
      }
      claim_evaluation_candidates: {
        Args: { p_ids: string[]; p_lease_minutes?: number; p_limit: number }
        Returns: {
          company_id: string
          discovered_from: string
          domain: string
          industry: string
          region: string
        }[]
      }
      close_jobs: {
        Args: { p_ids: string[]; p_reason: string }
        Returns: number
      }
      touch_verified: { Args: { p_ids: string[] }; Returns: number }
      insight_friction: {
        Args: {
          p_country?: string
          p_exclude?: string[]
          p_from: string
          p_now?: string
          p_to: string
        }
        Returns: Json
      }
      insight_snapshot: {
        Args: { p_country?: string; p_exclude?: string[]; p_rates: Json }
        Returns: {
          metrics: Json
          scope_key: string
          scope_type: string
        }[]
      }
      insight_stats: {
        Args: {
          p_cohort_before?: string
          p_country?: string
          p_exclude?: string[]
          p_from: string
          p_rates: Json
          p_to: string
        }
        Returns: Json
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      job_location_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          kind: string
          n: number
          role_family: string
          value: string
        }[]
      }
      location_stat_jobs: {
        Args: {
          p_city?: string | null
          p_country?: string | null
          p_family?: string | null
          p_limit?: number
          p_remote?: boolean
        }
        Returns: {
          company_id: string
          countries: string[]
          first_seen_at: string
          posted_at: string | null
          salary_currency: string | null
          salary_max: number | null
          salary_min: number | null
          seniority: string | null
          skills: string[]
          workplace: string
        }[]
      }
      jobs_needing_embedding: {
        Args: { p_candidates?: Json; p_limit?: number }
        Returns: {
          company_name: string
          description: string
          id: string
          location_raw: string
          role_family: string
          seniority: string
          skills: string[]
          title: string
        }[]
      }
      jobs_needing_facts: {
        Args: { p_countries?: string[]; p_limit?: number }
        Returns: {
          company_name: string
          department: string
          description: string
          id: string
          location_raw: string
          title: string
        }[]
      }
      mark_jobs_missing: {
        Args: { p_ids: string[] }
        Returns: {
          job_id: string
          missing_count: number
          status: string
        }[]
      }
      mark_jobs_seen: { Args: { p_ids: string[] }; Returns: number }
      market_health: {
        Args: Record<PropertyKey, never>
        Returns: {
          active: number
          country: string
          demand: number
          job_companies: number
          jobs: number
          jobs_7d: number
          needs_review: number
          pipeline: number
          rejected_no_source: number
          rejected_other: number
          unevaluated: number
        }[]
      }
      product_stats: { Args: { p_since: string }; Returns: Json }
      refresh_city_location_count: { Args: { p_city: string }; Returns: number }
      refresh_country_location_count: { Args: { p_country: string }; Returns: number }
      refresh_job_location_counts: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      refresh_remote_location_count: { Args: Record<PropertyKey, never>; Returns: number }
      refresh_company_countries: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      refresh_company_demand: {
        Args: { p_countries: string[]; p_scope_regions?: string[] }
        Returns: number
      }
      run_stats: {
        Args: { p_since: string }
        Returns: {
          failed: number
          method: string
          ok: number
          soft: number
          top_error: string
          total: number
        }[]
      }
      shortlist_jobs: {
        Args: {
          p_candidate_id: string
          p_countries?: string[]
          p_employment_types?: string[]
          p_exclude_company_ids?: string[]
          p_exclude_industries?: string[]
          p_languages?: string[]
          p_limit?: number
          p_max_years?: number
          p_office_country?: string
          p_office_places?: string[]
          p_regions?: string[]
          p_role_families?: string[]
          p_scope_regions?: string[]
          p_seniorities?: string[]
          p_since?: string
          p_workplaces?: string[]
        }
        Returns: {
          job_id: string
          similarity: number
        }[]
      }
      strike_long_listed: { Args: { p_ids: string[] }; Returns: number }
      titles_needing_profile: {
        Args: {
          p_countries?: string[]
          p_limit?: number
          p_scope_regions?: string[]
        }
        Returns: {
          title: string
        }[]
      }
      touch_long_listed: { Args: { p_ids: string[] }; Returns: number }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
