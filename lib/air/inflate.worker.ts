import { serve } from "@/lib/helper";
import { buffersOf, work } from "./work";

serve(work, buffersOf);
