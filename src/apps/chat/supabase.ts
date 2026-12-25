import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "./Chat";

const projectURL = "https://vtxnhauvmmbwrztpmsuq.supabase.co";
const publishableAPIKey = "sb_publishable_fH2b-bBB5OIuJ8jFNtK8Cg_onFY3P5L";

export let supabase: SupabaseClient;

// Called when the chat opens, so other pages never create a client
export function initSupabase(){
    if (supabase === undefined) supabase = createClient(projectURL, publishableAPIKey);
}

export const retrieveProfile = async (user_id: string) => {
    const { data: profileData, error: profileRetrievalError } = await supabase
        .from('profiles')
        .select('username, pfp_path')
        .eq('id', user_id)
        .single();
    if (profileRetrievalError){
        console.log("Error retrieving user profile::", profileRetrievalError);
        alert('Error retrieving profile')
        return null;
    }
    let profileWithPFP: Profile = profileData;
    if (profileData.pfp_path){
        const { data: pfpData } = await supabase
            .storage
            .from("profile_pics")
            .getPublicUrl(profileData.pfp_path);
        profileWithPFP = {...profileWithPFP, pfpUrl: pfpData.publicUrl};
    }
    return profileWithPFP;
}
