import { createContext } from "react";

import type { UpdateNotice } from "../session/updateNotice";

/** The "please update" notice that the screens here belong to (F-T-051-238, 256). Null: none is followed. */
export const UpdateContext = createContext<UpdateNotice | null>(null);
